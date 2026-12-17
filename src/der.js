// Just enough DER (ASN.1) to write X.509 certificates; node:crypto signs, but has no writer.

const len = (n) => {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};

/** @param {number} tag @param {Buffer[]} parts */
export const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), len(body.length), body]);
};

export const seq = (...items) => tlv(0x30, ...items);
export const set = (...items) => tlv(0x31, ...items);
export const bool = (v) => tlv(0x01, Buffer.from([v ? 0xff : 0x00]));
export const nul = () => Buffer.from([0x05, 0x00]);
export const octets = (buf) => tlv(0x04, buf);
export const bits = (buf) => tlv(0x03, Buffer.from([0]), buf); // no unused bits
export const utf8 = (s) => tlv(0x0c, Buffer.from(s, 'utf8'));
export const explicit = (n, ...items) => tlv(0xa0 | n, ...items); // [n] constructed
export const implicit = (n, buf) => tlv(0x80 | n, buf); // [n] primitive, e.g. a dNSName

// A non-negative INTEGER from a small number (0-255) or big-endian bytes.
export function int(v) {
  let buf = typeof v === 'number' ? Buffer.from([v]) : Buffer.from(v);
  while (buf.length > 1 && buf[0] === 0 && !(buf[1] & 0x80)) buf = buf.subarray(1);
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]);
  return tlv(0x02, buf);
}

export function oid(dotted) {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [40 * a + b];
  for (const n of rest) {
    const chunk = [n & 0x7f];
    for (let v = n >>> 7; v > 0; v >>>= 7) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

// UTCTime until 2049, GeneralizedTime after, as RFC 5280 requires.
export function time(date) {
  const iso = date.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
  return date.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(iso.slice(2))) : tlv(0x18, Buffer.from(iso));
}

// BIT STRING for KeyUsage: bit 0 is the most significant bit of the first byte.
export function flags(...positions) {
  const bytes = Buffer.alloc(Math.floor(Math.max(...positions) / 8) + 1);
  for (const p of positions) bytes[p >> 3] |= 0x80 >> (p & 7);
  let unused = 0;
  while (unused < 7 && !(bytes[bytes.length - 1] & (1 << unused))) unused++;
  return tlv(0x03, Buffer.from([unused]), bytes);
}
