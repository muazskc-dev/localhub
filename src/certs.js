// HTTPS for name.localhost: a certificate authority made on this computer, with a name
// constraint so it can only vouch for localhost and its subdomains (never a real website), and
// one certificate per name, made when a browser first asks for it.
// `lochub trust` creates the authority and adds it to the user's trust store; `lochub untrust`
// removes it. The key never leaves the config folder.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { configDir } from './config.js';
import * as der from './der.js';

const OID = {
  ecdsaSha256: '1.2.840.10045.4.3.2', org: '2.5.4.10', cn: '2.5.4.3',
  basicConstraints: '2.5.29.19', keyUsage: '2.5.29.15', extKeyUsage: '2.5.29.37', serverAuth: '1.3.6.1.5.5.7.3.1',
  subjectAltName: '2.5.29.17', nameConstraints: '2.5.29.30', subjectKeyId: '2.5.29.14', authorityKeyId: '2.5.29.35',
};
const DAY = 86_400_000;
const LOCALHOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*localhost$/;

const name = (cn) => der.seq(der.set(der.seq(der.oid(OID.org), der.utf8('LocalHub'))), der.set(der.seq(der.oid(OID.cn), der.utf8(cn))));
const ext = (id, critical, value) => der.seq(der.oid(id), ...(critical ? [der.bool(true)] : []), der.octets(value));
const keyId = (publicKey) => crypto.createHash('sha1').update(publicKey.export({ type: 'spki', format: 'der' })).digest();
const pem = (buf) => `-----BEGIN CERTIFICATE-----\n${buf.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
const cnOf = (cert) => /CN=([^\n]+)/.exec(new crypto.X509Certificate(cert).subject)?.[1] ?? '';

/**
 * Signs a certificate. Low level: issue() is what the gateway uses.
 * @param {{ subject: string, issuer: string, publicKey: crypto.KeyObject, signingKey: crypto.KeyObject, days: number, extensions: Buffer[] }} o
 */
export function buildCert({ subject, issuer, publicKey, signingKey, days, extensions }) {
  const algorithm = der.seq(der.oid(OID.ecdsaSha256));
  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  const from = new Date(Date.now() - DAY); // a day of slack for a wrong clock
  const tbs = der.seq(
    der.explicit(0, der.int(2)), der.int(serial), algorithm, name(issuer),
    der.seq(der.time(from), der.time(new Date(from.getTime() + days * DAY))),
    name(subject), publicKey.export({ type: 'spki', format: 'der' }), der.explicit(3, der.seq(...extensions)),
  );
  return pem(der.seq(tbs, algorithm, der.bits(crypto.sign('sha256', tbs, signingKey))));
}

/** @returns {{ cert: string, key: string }} PEM certificate and PKCS#8 key */
export function createCa() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const cn = `LocalHub development CA (${os.hostname()})`;
  const cert = buildCert({
    subject: cn, issuer: cn, publicKey, signingKey: privateKey, days: 5 * 365,
    extensions: [
      ext(OID.basicConstraints, true, der.seq(der.bool(true), der.int(0))),
      ext(OID.keyUsage, true, der.flags(5, 6)), // keyCertSign, cRLSign
      // permittedSubtrees: dNSName "localhost", which covers localhost and every name under it.
      ext(OID.nameConstraints, true, der.seq(der.explicit(0, der.seq(der.implicit(2, Buffer.from('localhost')))))),
      ext(OID.subjectKeyId, false, der.octets(keyId(publicKey))),
    ],
  });
  return { cert, key: String(privateKey.export({ type: 'pkcs8', format: 'pem' })) };
}

/** A certificate for one name under localhost, signed by `ca`. */
export function issue(ca, host) {
  if (!LOCALHOST_NAME.test(host)) throw new Error(`Only names under localhost get a certificate, not ${host}`);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const caKey = crypto.createPrivateKey(ca.key);
  const cert = buildCert({
    subject: host, issuer: cnOf(ca.cert), publicKey, signingKey: caKey, days: 365,
    extensions: [
      ext(OID.basicConstraints, true, der.seq()),
      ext(OID.keyUsage, true, der.flags(0)), // digitalSignature
      ext(OID.extKeyUsage, false, der.seq(der.oid(OID.serverAuth))),
      ext(OID.subjectAltName, false, der.seq(der.implicit(2, Buffer.from(host)))),
      ext(OID.authorityKeyId, false, der.seq(der.implicit(0, keyId(crypto.createPublicKey(caKey))))),
      ext(OID.subjectKeyId, false, der.octets(keyId(publicKey))),
    ],
  });
  return { cert, key: String(privateKey.export({ type: 'pkcs8', format: 'pem' })) };
}

// TLS options that answer every name under localhost with a certificate made on first use.
export function tlsOptions(ca) {
  const cache = new Map();
  const context = (host) => {
    if (!cache.has(host)) {
      if (cache.size > 500) cache.clear();
      cache.set(host, tls.createSecureContext(issue(ca, host)));
    }
    return cache.get(host);
  };
  const fallback = issue(ca, 'localhost'); // clients that send no name (SNI)
  return {
    ...fallback,
    SNICallback: (servername, cb) => {
      try {
        cb(null, context(String(servername).toLowerCase()));
      } catch (err) {
        cb(err);
      }
    },
  };
}

// ---------- files and the trust store ----------

const files = () => {
  const dir = path.join(configDir(), 'certs');
  return { dir, cert: path.join(dir, 'ca.crt'), key: path.join(dir, 'ca.key'), trusted: path.join(dir, 'trusted') };
};

export function loadCa() {
  const f = files();
  try {
    return { cert: fs.readFileSync(f.cert, 'utf8'), key: fs.readFileSync(f.key, 'utf8') };
  } catch {
    return null;
  }
}

export const isTrusted = () => fs.existsSync(files().trusted);

function saveCa(ca) {
  const f = files();
  fs.mkdirSync(f.dir, { recursive: true });
  fs.writeFileSync(f.key, ca.key, { mode: 0o600 });
  fs.writeFileSync(f.cert, ca.cert);
}

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { windowsHide: false }, (err, stdout, stderr) => (err ? reject(new Error(`${cmd} failed: ${(stderr || stdout || err.message).trim()}`)) : resolve(stdout)));
});

const keychain = () => path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');

/**
 * Creates the authority if needed and adds it to the user's trust store.
 * @returns {Promise<{ installed: boolean, cert: string, steps?: string[] }>} steps: what to run by hand (Linux)
 */
export async function trust() {
  const f = files();
  let ca = loadCa();
  if (!ca) {
    ca = createCa();
    saveCa(ca);
  }
  if (process.platform === 'win32') await run('certutil', ['-user', '-addstore', 'Root', f.cert]);
  else if (process.platform === 'darwin') await run('security', ['add-trusted-cert', '-r', 'trustRoot', '-k', keychain(), f.cert]);
  else {
    return {
      installed: false, cert: f.cert,
      steps: [
        `sudo cp "${f.cert}" /usr/local/share/ca-certificates/localhub.crt && sudo update-ca-certificates`,
        `certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "LocalHub" -i "${f.cert}"   # Chrome (needs libnss3-tools)`,
        `Firefox: Settings > Privacy & Security > Certificates > View Certificates > Authorities > Import "${f.cert}"`,
      ],
    };
  }
  fs.writeFileSync(f.trusted, new Date().toISOString());
  return { installed: true, cert: f.cert };
}

/** Removes the authority from the trust store and deletes its files. */
export async function untrust() {
  const f = files();
  const ca = loadCa();
  if (!ca) return { removed: false };
  if (process.platform === 'win32') await run('certutil', ['-user', '-delstore', 'Root', new crypto.X509Certificate(ca.cert).serialNumber]).catch(() => {});
  else if (process.platform === 'darwin') await run('security', ['delete-certificate', '-c', cnOf(ca.cert), keychain()]).catch(() => {});
  fs.rmSync(f.dir, { recursive: true, force: true });
  return { removed: true };
}
