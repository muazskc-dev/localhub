// Interactive terminal UI. Starts the panel server in this process (or attaches to one that is
// already running) and drives everything through the same HTTP API the web panel uses.
import readline from 'node:readline';
import { openUrl } from '../system.js';
import { connect, otherVersion, startOrAttach } from './client.js';
import { SCREEN } from './term.js';
import { qrBlocks } from '../qr.js';
import { formKey, formValues, paletteKey } from './forms.js';
import { relaunch } from '../updates.js';
import { LANGS, currentLang, detectLang, saveLang, setLang, t } from './i18n.js';
import { SETTING_ROWS, TABS, SOURCES, initialState, frame, introDone, visiblePorts, scriptRows, allRuns, overviewRows } from './view.js';

const MAX_LOG_LINES = 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runTui({ port, version, lang }) {
  setLang(detectLang(lang));
  /** @type {(resume: any[]) => void} */
  let restartInto = () => {};
  const server = await startOrAttach(port, version, { autoStart: true, updates: true, onRestart: (resume) => restartInto(resume) });
  const client = await connect(port);
  const url = `http://127.0.0.1:${port}/`;
  const out = process.stdout;
  const stdin = process.stdin;
  const quiet = !!(process.env.NO_COLOR || process.env.CI || process.env.LOCALHUB_NO_ANIM || process.env.TERM === 'dumb');
  const s = initialState({ version, url, owned: !!server });
  if (!server) s.otherVersion = await otherVersion(port, version);
  if (!quiet) s.introAt = Date.now();
  const abort = new AbortController();
  let stopped = false;

  // ---------- screen ----------
  let last = '';
  function draw() {
    if (stopped) return;
    const W = Math.max(20, (out.columns || 80) - 1);
    const H = Math.max(8, out.rows || 24);
    const text = SCREEN.home + frame(s, W, H, Date.now()).map((l) => l + SCREEN.clearLine).join('\r\n') + SCREEN.clearBelow;
    if (text !== last) out.write(text);
    last = text;
  }
  const restore = () => out.write(SCREEN.leave);
  out.write(SCREEN.enter);
  process.on('exit', restore);
  out.on('resize', () => { last = ''; draw(); });
  const ticker = setInterval(draw, 80);

  const toast = (text, kind = 'info') => { s.toast = { text, kind, at: Date.now() }; };
  const fail = (err) => toast(err.message, 'error');

  // ---------- data ----------
  const loaders = {
    ports: async () => { s.ports = (await client.get('/api/ports')).ports; },
    projects: async () => { s.projects = (await client.get('/api/projects')).projects; },
    system: async () => { s.system = await client.get('/api/system'); },
    suggestions: async () => { s.suggestions = (await client.get('/api/discover')).suggestions; },
    shares: async () => { s.shares = await client.get('/api/shares'); },
    hub: async () => { s.hub = (await client.get('/api/settings')).settings; },
    updates: async () => { s.updates = await client.get('/api/updates'); },
  };
  loaders.shares().catch(() => {});
  loaders.updates().catch(() => {});
  loaders.suggestions().catch(() => {});
  for (const [name, ms] of [['ports', 2000], ['projects', 3000], ['system', 2000]]) {
    (async () => {
      while (!stopped) {
        await loaders[name]().catch(fail);
        await sleep(ms);
      }
    })();
  }
  client.events((event, data) => {
    if (event === 'log') {
      const lines = s.logs.get(data.key);
      if (lines) {
        lines.push(data);
        if (lines.length > MAX_LOG_LINES) lines.shift();
      }
    } else if (event === 'run') loaders.projects().catch(fail);
    else if (event === 'scan' && s.scan?.running) s.scan.progress = data;
    else if (event === 'shares' && s.shares) s.shares = { ...s.shares, shares: data.shares };
    else if (event === 'update') {
      const before = s.updates;
      s.updates = { ...before, ...data };
      if (data.installed && data.installed !== before?.installed) toast(t('updates.installedToast', { version: data.installed }), 'ok');
    } else if (event === 'update-line' && s.updates?.installing) toast(data.line, 'info');
    else if (event === 'cloudflared') {
      const mb = (n) => (n / 1048576).toFixed(1);
      s.toast = { text: `${t('shares.downloading')} ${mb(data.received)}${data.total ? ` / ${mb(data.total)}` : ''} MB`, kind: 'info', at: Date.now() };
    }
    else if (event === 'failure') {
      s.toast = { text: t('tui.failed', { name: `${data.project}:${data.script}`, summary: data.summary || `exit ${data.exitCode}` }), kind: 'error', at: Date.now() + 6000 };
    }
  }, abort.signal);

  async function loadLogs(run) {
    if (!run || s.logs.has(run.key)) return;
    s.logs.set(run.key, []);
    const { lines } = await client.get(`/api/logs?id=${encodeURIComponent(run.projectId)}&script=${encodeURIComponent(run.script)}`);
    s.logs.set(run.key, lines);
  }

  // ---------- actions ----------
  const ask = (text, onYes) => { s.confirm = { text, onYes }; };

  // Start All: the project's stack in order; says which step failed.
  function startTogether(p) {
    (async () => {
      toast(t('projects.starting', { project: p.name, steps: (p.startList || []).join(' → ') }), 'info');
      const { failed } = await client.post('/api/projects/start-together', { id: p.id });
      if (failed) toast(t('projects.stepFailed', { script: failed.script, reason: failed.reason }), 'error');
      else toast(t('projects.allStarted', { project: p.name }), 'ok');
      await loaders.projects();
    })().catch(fail);
  }

  async function runScript(project, script, force = false) {
    try {
      await client.post('/api/run', { id: project.id, script, force });
      toast(t('tui.started', { name: `${project.name}:${script}` }), 'ok');
    } catch (err) {
      const c = err.body?.conflict;
      if (err.status !== 409 || !c) return fail(err);
      ask(t('tui.conflict', { port: c.port, name: c.name || t('tui.anotherProcess'), pid: c.pid, script }), () => runScript(project, script, true));
    }
    await loaders.projects().catch(fail);
  }

  async function stopScript(project, script) {
    await client.post('/api/stop', { id: project.id, script }).then(() => toast(t('tui.stopped', { name: `${project.name}:${script}` }), 'ok'), fail);
  }

  async function toggle(project, script, run) {
    if (run?.status === 'running') return stopScript(project, script);
    return runScript(project, script);
  }

  function killPort(p) {
    if (p.container) {
      const c = p.container;
      return ask(t('tui.stopContainer', { name: c.name, image: c.image }), async () => {
        await client.post('/api/docker/stop', { id: c.id }).then(() => toast(t('tui.containerStopped', { name: c.name }), 'ok'), fail);
        await loaders.ports().catch(fail);
      });
    }
    if (p.protected) return toast(t('tui.isProtected', { pid: p.pid, reason: p.protected }), 'error');
    // A port the user protected asks with its own question, and only then overrides.
    ask(t(p.userProtected ? 'tui.stopProtected' : 'tui.stopProcess', { name: p.name || t('tui.process'), pid: p.pid, port: p.port }), async () => {
      try {
        const r = await client.post('/api/kill', { port: p.port, pid: p.pid, override: !!p.userProtected });
        toast(t('tui.killed', { pid: p.pid }) + (r.tree.length > 1 ? ` ${t('tui.andChildren', { count: r.tree.length - 1 })}` : '') + (r.forced ? ` ${t('tui.forced')}` : ''), 'ok');
      } catch (err) {
        fail(err);
      }
      await loaders.ports().catch(fail);
    });
  }

  async function scan() {
    if (s.scan?.running) return;
    const cidr = s.networks?.[0]?.cidr;
    s.scan = { running: true, cidr, startedAt: Date.now(), progress: null };
    try {
      s.scan = { running: false, result: await client.post('/api/scan', {}) };
      s.sel.network = 0;
    } catch (err) {
      s.scan = { running: false, error: err.message };
    }
  }

  async function quit() {
    if (stopped) return;
    stopped = true;
    clearInterval(ticker);
    abort.abort();
    restore();
    process.off('exit', restore);
    if (server) {
      const n = allRuns(s).filter((r) => r.status === 'running').length;
      if (n) console.log(t('tui.stopping', { count: n }));
      await server.shutdown().catch(() => {});
    }
    process.exit(0);
  }

  function requestQuit() {
    const n = server ? allRuns(s).filter((r) => r.status === 'running').length : 0;
    if (n) ask(t('tui.quitConfirm', { count: n }), quit);
    else quit();
  }

  // A QR code that opens the port on a phone on the same network.
  async function showPhone(p) {
    if (!p.exposed) return void (s.qr = { text: t('tui.qrNotExposed') });
    s.networks ??= (await client.get('/api/network')).networks;
    const address = s.networks?.[0]?.address;
    if (!address) return void (s.qr = { text: t('tui.qrNoNetwork') });
    const link = `http://${address}:${p.port}/`;
    s.qr = { text: t('tui.qrTitle', { url: link }), lines: qrBlocks(link) };
  }

  // ---------- updates ----------
  // The server hands over to the new version: give the terminal back, then start it here.
  restartInto = (resume) => {
    stopped = true;
    clearInterval(ticker);
    abort.abort();
    restore();
    process.off('exit', restore);
    stdin.removeListener('keypress', onKey);
    if (stdin.isTTY) stdin.setRawMode(false);
    stdin.pause();
    relaunch(process.argv.slice(2), resume);
  };

  async function restartForUpdate() {
    const r = await client.post('/api/updates/restart');
    toast(t('updates.restarting'), 'info');
    // Attached to another LocalHub: it restarts by itself; this terminal has nothing left to show.
    if (!server) {
      await sleep(500);
      quitAttached(t('tui.restartedElsewhere'));
    }
    return r;
  }

  // U: install the new version and start it at once (asking first when scripts run).
  function updateNow() {
    const u = s.updates;
    if (!u) return;
    if (!u.available && !u.installed) return toast(u.checks === false ? t('updates.checksOff') : t('updates.upToDate'), 'info');
    if (!u.installed && !u.command) return toast(t(`updates.manual.${['npx', 'git'].includes(u.method) ? u.method : 'unknown'}`), 'info');
    const running = allRuns(s).filter((r) => r.status === 'running').length;
    const go = async () => {
      if (!s.updates.installed) {
        toast(t('updates.installing', { version: u.latest }), 'info');
        s.updates = { ...s.updates, ...(await client.post('/api/updates/install')) };
      }
      if (!s.updates.canRestart) return toast(t('updates.restartYourself', { version: s.updates.installed }), 'ok');
      await restartForUpdate();
    };
    ask(running ? `${t('tui.updateConfirm', { version: u.installed ?? u.latest })} ${t('updates.confirmText', { count: running })}` : t('tui.updateConfirm', { version: u.installed ?? u.latest }), go);
  }

  function quitAttached(message) {
    stopped = true;
    clearInterval(ticker);
    abort.abort();
    restore();
    process.off('exit', restore);
    console.log(message);
    process.exit(0);
  }

  // ---------- settings, shares, palette ----------
  async function setPort(p, patch, message) {
    await client.post('/api/ports/settings', { port: p.port, ...patch });
    toast(message, 'ok');
    await loaders.ports();
  }

  const opt = (list) => list.map((v) => [v, v]);
  function projectForm(pr) {
    const names = Object.keys(pr.scripts || {});
    s.form = {
      title: t('ps.title', { project: pr.name }), sel: 0,
      fields: [
        { key: 'defaultScript', label: t('ps.defaultScript'), type: 'choice', value: pr.defaultScript ?? '', options: [['', t('ps.auto')], ...opt(names)], hint: t('ps.defaultHint') },
        pr.kinds?.includes('node') && { key: 'pm', label: t('ps.pm'), type: 'choice', value: pr.pmOverride ?? '', options: [['', t('ps.pmDetected', { pm: pr.pmDetected || 'npm' })], ...opt(['npm', 'pnpm', 'yarn', 'bun'])] },
        { key: 'port', label: t('ps.port'), type: 'number', value: pr.port ?? '', hint: t('ps.portHint') },
        { key: 'expose', label: t('ps.expose'), type: 'bool', value: !!pr.expose, hint: t('ps.exposeHint') },
        { key: 'nodeEnv', label: 'NODE_ENV', type: 'choice', value: pr.nodeEnv ?? '', options: [['', t('ps.unset')], ...opt(['development', 'production', 'test'])] },
        { key: 'envFile', label: t('ps.envFile'), type: 'text', value: pr.envFile ?? '', hint: (pr.envFiles || []).join('  ') || t('ps.envFileHint') },
        { key: 'autoStart', label: t('ps.autoStart'), type: 'bool', value: !!pr.autoStart },
        { key: 'restartOnCrash', label: t('ps.restartOnCrash'), type: 'bool', value: !!pr.restartOnCrash, hint: t('ps.restartHint') },
        { key: 'openOnReady', label: t('ps.openOnReady'), type: 'bool', value: !!pr.openOnReady },
        { key: 'notify', label: t('ps.notify'), type: 'bool', value: pr.notify !== false },
        { key: 'displayName', label: t('ps.displayName'), type: 'text', value: pr.displayName ?? '' },
      ].filter(Boolean),
      onSave: async (v) => {
        await client.post('/api/projects/settings', {
          id: pr.id, defaultScript: v.defaultScript || null, pm: v.pm || null, port: v.port === '' ? null : Number(v.port), expose: v.expose,
          nodeEnv: v.nodeEnv || null, envFile: v.envFile || null, autoStart: v.autoStart, restartOnCrash: v.restartOnCrash,
          openOnReady: v.openOnReady, notify: v.notify, displayName: v.displayName || null,
        });
        toast(t('ps.saved', { project: v.displayName || pr.packageName || pr.name }), 'ok');
        await loaders.projects();
      },
    };
  }

  // Running projects and other dev servers that may be shared.
  function shareTargets() {
    const running = (s.projects || []).filter((p) => p.runs.some((r) => r.status === 'running'));
    const ports = (s.ports || []).filter((x) => !x.run && (x.project || x.source === 'orphan') && !x.protected && !x.userProtected && !['system', 'service', 'self'].includes(x.source));
    return [...running.map((p) => [`p:${p.id}`, p.name]), ...ports.map((x) => [`port:${x.port}`, `:${x.port} ${x.project?.name || x.name || ''}`])];
  }
  async function shareForm(preset) {
    if (!s.shares) await loaders.shares();
    if (!s.shares.cloudflared) {
      if (!s.shares.canDownload) return toast(`${t('tui.noCloudflared')} ${s.shares.installHint}`, 'error');
      // One question, then the download (progress in the footer), then on to the share form.
      return ask(t('tui.downloadCloudflared'), async () => {
        toast(t('shares.downloading'), 'info');
        await client.post('/api/cloudflared/install');
        toast(t('shares.downloaded'), 'ok');
        await loaders.shares();
        await shareForm(preset);
      });
    }
    const targets = shareTargets();
    if (!targets.length) return toast(t('shares.nothingRunning'), 'error');
    s.form = {
      title: t('shares.dialogTitle'), sel: 0,
      fields: [
        { key: 'target', label: t('shares.what'), type: 'choice', value: preset && targets.some(([v]) => v === preset) ? preset : targets[0][0], options: targets, hint: t('shares.warning') },
        { key: 'kind', label: t('shares.kind'), type: 'choice', value: 'quick', options: [['quick', 'trycloudflare.com'], ...(s.shares.token ? [['domain', t('shares.kindDomain')]] : [])] },
        { key: 'hostname', label: t('shares.hostname'), type: 'text', value: '', hint: 'demo.example.com' },
        { key: 'password', label: t('shares.passwordLabel'), type: 'choice', value: 'generate', options: [['generate', t('shares.password.generate')], ['none', t('shares.password.none')]] },
        { key: 'expires', label: t('shares.expires'), type: 'choice', value: 60, options: [[60, t('shares.hours', { count: 1 })], [15, t('shares.minutes', { count: 15 })], [480, t('shares.hours', { count: 8 })], [1440, t('shares.day')], [null, t('shares.never')]] },
        { key: 'viewOnly', label: t('shares.viewOnly'), type: 'bool', value: false },
      ],
      onSave: async (v) => {
        const [type, id] = v.target.split(/:(.*)/);
        toast(t('shares.starting'), 'info');
        const { share } = await client.post('/api/shares', {
          ...(type === 'p' ? { projectId: id } : { port: Number(id) }), kind: v.kind, hostname: v.hostname || undefined,
          password: v.password === 'generate', expiresIn: v.expires, viewOnly: v.viewOnly,
        });
        toast(t('tui.shared', { name: share.name, url: share.url }) + (share.password ? `  ${t('shares.passwordIs')} ${share.password}` : ''), 'ok');
        s.toast.at = Date.now() + 20000; // keep the address on screen a while
        s.tab = 'shares';
        await loaders.shares();
      },
    };
  }

  async function changeSetting(k) {
    if (!s.hub) return;
    const save = async (patch) => {
      const r = await client.post('/api/settings', patch);
      s.hub = r.settings;
      toast(r.autostart?.temporary ? t('settings.npxWarning') : t('settings.saved'), r.autostart?.temporary ? 'error' : 'ok');
    };
    if (k === 'tunnelToken') {
      s.prompt = { label: t('tui.tokenPrompt'), value: '', secret: true, onSubmit: async (v) => { if (v.trim()) { await client.post('/api/tunnel', { token: v.trim() }); toast(t('shares.tokenSaved'), 'ok'); await loaders.shares(); } } };
    } else if (k === 'autoUpdate' && s.hub.autoUpdate) {
      ask(t('tui.autoUpdateOffConfirm'), () => save({ autoUpdate: false })); // fixes would then wait for a manual update
    } else if (typeof s.hub[k] === 'boolean') await save({ [k]: !s.hub[k] });
    else {
      const current = Array.isArray(s.hub[k]) ? s.hub[k].join(', ') : String(s.hub[k]);
      s.prompt = { label: t(`tui.setting.${k}`), value: current, onSubmit: (v) => save({ [k]: k === 'scanPorts' ? v.split(/[\s,]+/).filter(Boolean).map(Number) : Number(v) }) };
    }
  }

  // Every action of the screen, searchable.
  function paletteCommands() {
    const cmds = TABS.map((tab) => ({ label: t('palette.goTo', { page: t(`nav.${tab}`) }), group: t('palette.navigation'), run: () => { s.tab = tab; } }));
    for (const p of s.projects || []) {
      for (const script of Object.keys(p.scripts || {}).filter((x) => !p.hiddenScripts?.includes(x))) {
        const on = p.runs.some((r) => r.script === script && r.status === 'running');
        cmds.push(on ? { label: t('action.stopScript', { script, project: p.name }), group: p.name, run: () => stopScript(p, script) }
          : { label: t('action.runScript', { script, project: p.name }), group: p.name, run: () => runScript(p, script) });
      }
      cmds.push({ label: t('ps.title', { project: p.name }), group: p.name, run: () => projectForm(p) });
      if (p.runs.some((r) => r.status === 'running')) cmds.push({ label: t('shares.shareOf', { name: p.name }), group: p.name, run: () => shareForm(`p:${p.id}`) });
      if (p.url) cmds.push({ label: `${t('action.open')} ${p.url}`, group: p.name, run: () => openUrl(p.url) });
    }
    for (const x of s.shares?.shares || []) cmds.push({ label: `${t('shares.stop')}: ${x.name} ${x.url}`, group: t('shares.title'), run: () => client.post('/api/shares/stop', { id: x.id }).then(loaders.shares) });
    cmds.push({ label: t('tui.help.web'), group: 'LocalHub', run: () => openUrl(url) }, { label: t('tui.help.lang'), group: 'LocalHub', run: () => onKey('L', {}) });
    return cmds;
  }

  // ---------- keys ----------
  function move(tab, delta, count) {
    if (count === 0) return;
    s.sel[tab] = Math.min(count - 1, Math.max(0, Math.min(s.sel[tab], count - 1) + delta));
  }

  function onKey(str, key = {}) {
    if (key.ctrl && key.name === 'c') return quit();
    if (!introDone(s, Date.now())) {
      s.introAt = null;
      return;
    }
    if (s.confirm) {
      const { onYes } = s.confirm;
      s.confirm = null;
      if (str === 'y' || str === 'Y') Promise.resolve(onYes()).catch(fail);
      return;
    }
    if (s.prompt) {
      const pr = s.prompt;
      if (key.name === 'return') {
        s.prompt = null;
        Promise.resolve(pr.onSubmit(pr.value)).catch(fail);
      } else if (key.name === 'escape') {
        s.prompt = null;
        pr.onCancel?.();
      } else if (key.name === 'backspace') pr.value = pr.value.slice(0, -1);
      else if (str && !key.ctrl && !key.meta && str >= ' ') pr.value += str;
      pr.onChange?.(pr.value);
      return;
    }
    if (s.palette) {
      const r = paletteKey(s.palette, str, key);
      if (r === 'close') s.palette = null;
      else if (r?.run) {
        s.palette = null;
        Promise.resolve(r.run()).catch(fail);
      }
      return draw();
    }
    if (s.form) {
      const form = s.form;
      const r = formKey(form, str, key);
      if (r === 'cancel') s.form = null;
      else if (r === 'save') {
        s.form = null;
        Promise.resolve(form.onSave(formValues(form))).catch((err) => {
          s.form = form; // keep what was typed
          fail(err);
        });
      } else if (r?.prompt) {
        const field = r.prompt;
        s.prompt = { label: field.label, value: String(field.value ?? ''), onSubmit: (v) => { field.value = field.type === 'number' ? (v.trim() ? Number(v) : '') : v.trim(); } };
      }
      return draw();
    }
    if (s.help || s.qr) {
      s.help = false;
      s.qr = null;
      return;
    }
    if (str === ':' || (key.ctrl && key.name === 'k')) {
      s.palette = { query: '', sel: 0, commands: paletteCommands() };
      return draw();
    }

    const page = Math.max(1, (out.rows || 24) - 10);
    const delta = { up: -1, down: 1, pageup: -page, pagedown: page, home: -1e9, end: 1e9 }[key.name];
    if (str >= '1' && str <= String(TABS.length)) s.tab = TABS[Number(str) - 1];
    else if (key.name === 'tab') s.tab = TABS[(TABS.indexOf(s.tab) + (key.shift ? TABS.length - 1 : 1)) % TABS.length];
    else if (str === 'q') return requestQuit();
    else if (str === '?') s.help = true;
    else if (str === 'w') openUrl(url);
    else if (str === 'U') updateNow();
    else if (str === 'L') {
      const langs = Object.keys(LANGS);
      const next = langs[(langs.indexOf(currentLang()) + 1) % langs.length];
      setLang(next);
      saveLang(next);
      toast(t('tui.language', { name: LANGS[next] }), 'info');
    }
    else if (s.tab === 'overview') {
      // The Overview's projects: enter starts or stops the main task, l shows its output.
      const list = overviewRows(s);
      const p = list[Math.min(s.sel.overview, list.length - 1)];
      const main = p && (p.runs.find((r) => r.status === 'running')?.script ?? (p.defaultScript && p.scripts[p.defaultScript] ? p.defaultScript : p.main));
      const run = p && p.runs.find((r) => r.script === main);
      if (delta) move('overview', delta, list.length);
      else if (p && main && key.name === 'return') toggle(p, main, run);
      else if (p && str === 'A') startTogether(p);
      else if (p && str === 'l') {
        const runs = allRuns(s);
        const i = runs.findIndex((x) => x.projectId === p.id && x.script === main);
        if (i < 0) return toast(t('tui.noOutputFor', { script: main ?? p.name }), 'info');
        s.sel.logs = i;
        s.tab = 'logs';
      }
    } else if (s.tab === 'updates') {
      if (delta) s.sel.updates = Math.max(0, s.sel.updates + delta);
    } else if (s.tab === 'ports') {
      const list = visiblePorts(s);
      const p = list[Math.min(s.sel.ports, list.length - 1)];
      if (delta) move('ports', delta, list.length);
      else if (key.name === 'return') s.detail = !s.detail;
      else if (key.name === 'escape') s.detail = false;
      else if (str === '/') {
        const before = s.filter;
        s.prompt = { label: t('tui.searchLabel'), value: s.filter, onChange: (v) => { s.filter = v; s.sel.ports = 0; }, onSubmit: () => {}, onCancel: () => { s.filter = before; } };
      } else if (str === 'f') {
        s.source = SOURCES[(SOURCES.indexOf(s.source) + 1) % SOURCES.length];
        s.sel.ports = 0;
      } else if (p && str === 'k') killPort(p);
      else if (p && str === 'o') openUrl(p.url || `http://localhost:${p.port}/`);
      else if (p && str === 'p') showPhone(p).catch(fail);
      else if (p && str === '*') setPort(p, { pinned: !p.pinned }, t(p.pinned ? 'tui.unpinned' : 'tui.pinned', { port: p.port })).catch(fail);
      else if (p && str === '!') setPort(p, { protect: !p.userProtected }, t(p.userProtected ? 'tui.protectOff' : 'tui.protectOn', { port: p.port })).catch(fail);
      else if (p && str === 'n') s.prompt = { label: t('tui.notePrompt', { port: p.port }), value: p.note || '', onSubmit: (v) => setPort(p, { note: v.trim() || null }, t('portSettings.saved', { port: String(p.port) })) };
      else if (p && str === 'h') s.prompt = { label: t('tui.healthPrompt', { port: p.port }), value: p.healthPath || '/', onSubmit: (v) => setPort(p, { healthPath: v.trim() && v.trim() !== '/' ? v.trim() : null }, t('portSettings.saved', { port: String(p.port) })) };
      else if (p && str === 'S') shareForm(p.run ? `p:${p.run.projectId}` : `port:${p.port}`).catch(fail);
      else if (p && str === 'c') {
        client.get(`/api/check?port=${p.port}`).then((r) => toast(`:${p.port}  ${r.ok ? `HTTP ${r.status} · ${r.ms} ms` : r.error}`, r.ok ? 'ok' : 'error'), fail);
      }
    } else if (s.tab === 'projects') {
      const rows = scriptRows(s);
      const r = rows[Math.min(s.sel.projects, rows.length - 1)];
      if (delta) move('projects', delta, rows.length);
      else if (str === 'a') {
        s.prompt = {
          label: t('tui.addLabel'), value: '',
          onSubmit: async (v) => {
            if (!v.trim()) return;
            const { projects } = await client.post('/api/projects', { path: v });
            toast(t('tui.added', { name: projects[0].name }), 'ok');
            await Promise.all([loaders.projects(), loaders.suggestions()]);
          },
        };
      } else if (str === 'A' && s.suggestions?.length) {
        const paths = s.suggestions.map((f) => f.path);
        ask(t('tui.addSuggested', { count: paths.length }), async () => {
          await client.post('/api/projects', { paths });
          toast(t('tui.addedMany', { count: paths.length }), 'ok');
          await Promise.all([loaders.projects(), loaders.suggestions()]);
        });
      } else if (r && key.name === 'return') toggle(r.project, r.script, r.run);
      else if (r && str === 's') projectForm(r.project);
      else if (r && str === 'S') shareForm(`p:${r.project.id}`).catch(fail);
      else if (r && str === 'o' && r.project.url) openUrl(r.project.url);
      else if (r && str === 'p') {
        const own = (s.ports || []).filter((x) => (x.run?.projectId ?? x.project?.id) === r.project.id && ['localhub', 'external', 'orphan'].includes(x.source));
        const port = own.find((x) => x.port === r.project.lastPort) ?? own.sort((a, b) => a.port - b.port)[0];
        if (port) showPhone(port).catch(fail);
        else toast(t('tui.notRunning', { name: r.project.name }), 'info');
      }
      else if (r && str === 'r') {
        (async () => {
          if (r.run?.status === 'running') await client.post('/api/stop', { id: r.project.id, script: r.script });
          await runScript(r.project, r.script);
        })().catch(fail);
      } else if (r && str === 'l') {
        const runs = allRuns(s);
        const i = runs.findIndex((x) => x.projectId === r.project.id && x.script === r.script);
        if (i < 0) return toast(t('tui.noOutputFor', { script: r.script }), 'info');
        s.sel.logs = i;
        s.tab = 'logs';
      } else if (r && str === 'i') runScript(r.project, 'install');
      else if (r && str === 'A') startTogether(r.project);
      else if (r && str === 'x') {
        ask(t('tui.removeConfirm', { name: r.project.name }), async () => {
          await client.post('/api/projects/remove', { id: r.project.id });
          s.sel.projects = 0;
          await loaders.projects();
        });
      }
    } else if (s.tab === 'logs') {
      const runs = allRuns(s);
      if (key.name === 'left' || key.name === 'right') move('logs', key.name === 'left' ? -1 : 1, runs.length);
      const run = runs[Math.min(s.sel.logs, runs.length - 1)];
      if (run && key.name === 'return') toggle(run.project, run.script, run);
      if (key.name === 'escape' || key.name === 'backspace') s.tab = 'projects';
    } else if (s.tab === 'network') {
      const hosts = s.scan?.result?.hosts || [];
      if (delta) move('network', delta, hosts.length);
      else if (str === 's') scan();
      else if (str === 'o' && hosts[s.sel.network]) openUrl(`http://${hosts[s.sel.network].host}:${hosts[s.sel.network].ports[0]}/`);
    } else if (s.tab === 'shares') {
      const list = s.shares?.shares || [];
      const x = list[Math.min(s.sel.shares, list.length - 1)];
      if (delta) move('shares', delta, list.length);
      else if (str === 'n') shareForm().catch(fail);
      else if (x && str === 'o') openUrl(x.url);
      else if (x && str === 'x') ask(t('tui.stopShareConfirm', { name: x.name, url: x.url }), async () => { await client.post('/api/shares/stop', { id: x.id }); toast(t('shares.stopped', { name: x.name }), 'ok'); await loaders.shares(); });
    } else if (s.tab === 'settings') {
      if (delta) move('settings', delta, SETTING_ROWS.length);
      else if (key.name === 'return' || key.name === 'space') changeSetting(SETTING_ROWS[Math.min(s.sel.settings, SETTING_ROWS.length - 1)]).catch(fail);
    }

    if (s.tab === 'logs') loadLogs(allRuns(s)[s.sel.logs]).catch(fail);
    if (s.tab === 'network' && s.networks == null) client.get('/api/network').then((r) => { s.networks = r.networks; }, fail);
    if (s.tab === 'settings' && !s.hub) loaders.hub().catch(fail);
    if (s.tab === 'shares') loaders.shares().catch(fail);
    if (s.tab === 'updates') loaders.updates().catch(fail);
    draw();
  }

  readline.emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.on('keypress', onKey);
  process.on('SIGTERM', quit);
  draw();
}
