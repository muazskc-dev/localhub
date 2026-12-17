// Interactive terminal UI. Starts the panel server in this process (or attaches to one that is
// already running) and drives everything through the same HTTP API the web panel uses.
import readline from 'node:readline';
import { openUrl } from '../system.js';
import { connect, otherVersion, startOrAttach } from './client.js';
import { SCREEN } from './term.js';
import { qrBlocks } from '../qr.js';
import { LANGS, currentLang, detectLang, saveLang, setLang, t } from './i18n.js';
import { TABS, SOURCES, initialState, frame, introDone, visiblePorts, scriptRows, allRuns } from './view.js';

const MAX_LOG_LINES = 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runTui({ port, version, lang }) {
  setLang(detectLang(lang));
  const server = await startOrAttach(port, version, { autoStart: true });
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
  };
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
    ask(t('tui.stopProcess', { name: p.name || t('tui.process'), pid: p.pid, port: p.port }), async () => {
      try {
        const r = await client.post('/api/kill', { port: p.port, pid: p.pid });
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
    if (s.help || s.qr) {
      s.help = false;
      s.qr = null;
      return;
    }

    const page = Math.max(1, (out.rows || 24) - 10);
    const delta = { up: -1, down: 1, pageup: -page, pagedown: page, home: -1e9, end: 1e9 }[key.name];
    if (str >= '1' && str <= String(TABS.length)) s.tab = TABS[Number(str) - 1];
    else if (key.name === 'tab') s.tab = TABS[(TABS.indexOf(s.tab) + (key.shift ? TABS.length - 1 : 1)) % TABS.length];
    else if (str === 'q') return requestQuit();
    else if (str === '?') s.help = true;
    else if (str === 'w') openUrl(url);
    else if (str === 'L') {
      const langs = Object.keys(LANGS);
      const next = langs[(langs.indexOf(currentLang()) + 1) % langs.length];
      setLang(next);
      saveLang(next);
      toast(t('tui.language', { name: LANGS[next] }), 'info');
    }
    else if (s.tab === 'ports') {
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
    } else if (s.tab === 'network') {
      const hosts = s.scan?.result?.hosts || [];
      if (delta) move('network', delta, hosts.length);
      else if (str === 's') scan();
      else if (str === 'o' && hosts[s.sel.network]) openUrl(`http://${hosts[s.sel.network].host}:${hosts[s.sel.network].ports[0]}/`);
    }

    if (s.tab === 'logs') loadLogs(allRuns(s)[s.sel.logs]).catch(fail);
    if (s.tab === 'network' && s.networks == null) client.get('/api/network').then((r) => { s.networks = r.networks; }, fail);
    draw();
  }

  readline.emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.on('keypress', onKey);
  process.on('SIGTERM', quit);
  draw();
}
