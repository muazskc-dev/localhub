// Pure rendering for the terminal UI: state + size + time -> screen lines.
// No I/O here, so every screen can be tested with plain text (colours are off without a TTY).
import { paint, fit, width, spread, spinner, bar, formatBytes, formatUptime } from './term.js';

export const TABS = ['ports', 'projects', 'logs', 'network'];
const TAB_LABEL = { ports: 'Ports', projects: 'Projects', logs: 'Logs', network: 'Network' };
export const SOURCES = ['all', 'localhub', 'external', 'orphan', 'lan', 'docker', 'system'];
const isSystem = (p) => ['system', 'service', 'self'].includes(p.source);
const onLan = (p) => p.exposed && !isSystem(p);
const SOURCE_STYLE = { localhub: 'green', self: 'cyan', docker: 'cyan', orphan: 'yellow', external: 'white', service: 'gray', system: 'gray' };
const LOGO = ['▀▀▀▀▀▀▀▀▀', ' ▀▄ ● ▄▀ ', '   ▀▄▀   '];
const INTRO_MS = 650;

export function initialState({ version, url, owned }) {
  return {
    version, url, owned, tab: 'ports', introAt: null,
    ports: null, projects: null, system: null, networks: null,
    sel: { ports: 0, projects: 0, logs: 0, network: 0 },
    filter: '', source: 'all', detail: false,
    logs: new Map(), scan: null,
    prompt: null, confirm: null, toast: null, help: false,
  };
}

// ---------- derived data ----------

export function visiblePorts(s) {
  const q = s.filter.toLowerCase();
  return (s.ports || []).filter((p) =>
    (s.source === 'all' || p.source === s.source || (s.source === 'system' && isSystem(p)) || (s.source === 'lan' && onLan(p))) &&
    (!q || [p.port, p.name, p.project?.name, p.container?.name, p.label, p.cmd].some((v) => String(v ?? '').toLowerCase().includes(q))));
}

export function projectRows(s) {
  const rows = [];
  for (const p of s.projects || []) {
    rows.push({ type: 'project', project: p });
    for (const script of Object.keys(p.scripts || {})) {
      rows.push({ type: 'script', project: p, script, run: p.runs.find((r) => r.script === script) });
    }
  }
  return rows;
}

export const scriptRows = (s) => projectRows(s).filter((r) => r.type === 'script');

// Every run with output, running ones first, newest first.
export function allRuns(s) {
  return (s.projects || [])
    .flatMap((p) => p.runs.map((r) => ({ ...r, project: p })))
    .sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || b.startedAt - a.startedAt);
}

// ---------- pieces ----------

const isExited = (run) => run && run.status !== 'running';
const failed = (run) => isExited(run) && run.exitCode !== 0 && !run.stopped;

function statusDot(run, t) {
  if (run?.status === 'running') return paint(Math.floor(t / 600) % 2 ? 'green' : 'greenBright', '●');
  if (failed(run)) return paint('red', '✕');
  return paint('gray', '○');
}

// Scrolls a list so the selected row stays in view.
function windowed(items, sel, h) {
  const start = Math.min(Math.max(0, sel - Math.floor(h / 2)), Math.max(0, items.length - h));
  return { start, items: items.slice(start, start + h) };
}

// A table row from [text, width, style?, align?] cells, cut to the screen width.
function row(cells, W, selected) {
  const plain = cells.map(([text, n, , align]) => fit(text, n, align)).join(' ');
  const marker = selected ? paint('yellow', '▌') : ' ';
  if (width(plain) + 1 > W) return marker + fit(plain, W - 1);
  const styled = cells.map(([text, n, style, align]) => {
    const cell = fit(text, n, align);
    return style ? paint(style, cell) : cell;
  }).join(' ');
  return marker + (selected ? paint('bold', styled) : styled);
}

function center(line, W) {
  return ' '.repeat(Math.max(0, Math.floor((W - width(line)) / 2))) + line;
}

function logoLine(i, dot = 'yellow') {
  if (i !== 1) return paint('bold', LOGO[i]);
  const [a, b] = LOGO[1].split('●');
  return paint('bold', a) + paint(dot, '●') + paint('bold', b);
}

function header(s, W) {
  const running = allRuns(s).filter((r) => r.status === 'running').length;
  const ports = s.ports || [];
  const orphans = ports.filter((p) => p.source === 'orphan').length;
  const sys = s.system;
  const mem = sys ? Math.round((1 - sys.memory.free / sys.memory.total) * 100) : null;
  const summary = [
    `${ports.length} ports`,
    paint(running ? 'green' : 'gray', `${running} running`),
    orphans ? paint('yellow', `${orphans} orphaned`) : null,
  ].filter(Boolean).join(paint('gray', ' · '));
  const left = [
    ` ${logoLine(0)}  ${paint('bold', 'LocalHub')} ${paint('gray', s.version)}`,
    ` ${logoLine(1)}  ${paint('gray', 'ports · projects · network')}`,
    ` ${logoLine(2)}  ${summary}`,
  ];
  const right = [
    `${paint('green', '●')} ${paint('gray', s.owned ? 'web' : 'attached to')} ${s.url} `,
    sys ? `${paint('gray', 'cpu')} ${sys.cpu ?? '-'}%  ${paint('gray', 'mem')} ${mem}% ` : '',
    '',
  ];
  return left.map((l, i) => spread(l, right[i], W));
}

function tabs(s, W) {
  const parts = TABS.map((tab, i) => {
    const label = ` ${i + 1} ${TAB_LABEL[tab]} `;
    return tab === s.tab ? paint(['bold', 'inverse'], label) : paint('gray', label);
  });
  const line = parts.join(' ');
  return ' ' + line + paint('gray', ' ' + '─'.repeat(Math.max(0, W - 2 - width(line))));
}

// ---------- tabs ----------

function portsView(s, W, H, t) {
  if (!s.ports) return [paint('gray', ` ${spinner(t)} Reading ports…`)];
  const list = visiblePorts(s);
  const detailH = s.detail && list.length ? 6 : 0;
  const flex = Math.max(8, W - 74);
  const head = row([['PORT', 6, null, 'right'], ['PROCESS', 16], ['PID', 7, null, 'right'], ['PROJECT', flex], ['NET', 3], ['SOURCE', 14], ['UPTIME', 7, null, 'right'], ['MEMORY', 8, null, 'right']], W);
  const out = [paint('gray', head)];
  if (list.length === 0) {
    out.push(paint('gray', s.filter || s.source !== 'all' ? '  Nothing matches the filter.' : '  No listening TCP ports.'));
    return out;
  }
  const sel = Math.min(s.sel.ports, list.length - 1);
  const view = windowed(list, sel, H - 1 - detailH);
  view.items.forEach((p, i) => {
    const note = p.label || p.project?.name || (p.container ? `${p.container.name} (${p.container.image})` : '');
    const source = p.source + (p.stale ? ' · stale' : '');
    out.push(row([
      [p.port, 6, 'cyan', 'right'], [p.name ?? '-', 16], [p.pid ?? '-', 7, 'gray', 'right'], [note, flex], [onLan(p) ? 'LAN' : '', 3, 'yellow'],
      [source, 14, SOURCE_STYLE[p.source]], [formatUptime(p.uptime), 7, 'gray', 'right'], [formatBytes(p.memory), 8, 'gray', 'right'],
    ], W, view.start + i === sel));
  });
  if (detailH) {
    const p = list[sel];
    while (out.length < H - detailH) out.push('');
    const line = (k, v) => ` ${paint('gray', fit(k, 9))}${fit(v ?? '-', W - 11)}`;
    out.push(paint('gray', ` ${'╌'.repeat(W - 2)}`),
      line('command', p.cmd),
      line('process', `PID ${p.pid ?? '?'}  parent ${p.ppid ?? '?'}  ${p.protected ? `protected: ${p.protected}` : ''}`),
      line('address', p.addresses.map((a) => `${a}:${p.port}`).join('  ') + (onLan(p) ? '   reachable from your network' : '')),
      line(p.container ? 'container' : 'project', p.container ? `${p.container.name}  ${p.container.image}  ${p.container.id.slice(0, 12)}` : p.project ? `${p.project.name}  ${p.project.path ?? ''}` : null),
      line('started', p.run ? `by LocalHub (${p.run.script})` : p.source));
  }
  return out;
}

function projectsView(s, W, H, t) {
  if (!s.projects) return [paint('gray', ` ${spinner(t)} Loading projects…`)];
  if (s.projects.length === 0) return ['', paint('gray', '  No projects yet. Press a to add a project folder.')];
  const rows = projectRows(s);
  const scripts = rows.filter((r) => r.type === 'script');
  const selRow = scripts[Math.min(s.sel.projects, scripts.length - 1)];
  const view = windowed(rows, rows.indexOf(selRow), H);
  return view.items.map((r) => {
    if (r.type === 'project') {
      const p = r.project;
      const warn = p.needsInstall ? paint('yellow', `  ⚠ ${p.needsInstall} (i to install)`) : '';
      const missing = p.exists === false ? paint('red', '  folder missing') : '';
      return ` ${paint('bold', p.name)}  ${paint('gray', `${p.pm || '-'}  ${p.path}`)}${warn}${missing}`;
    }
    const run = r.run;
    const port = run?.status === 'running' && (run.logPort || r.project.lastPort);
    const state = run?.status === 'running' ? `${port ? `:${port}  ` : ''}${formatUptime(Math.round((t - run.startedAt) / 1000))}`
      : failed(run) ? `exit ${run.exitCode}` : '';
    const selected = r === selRow;
    const cmd = r.project.scripts[r.script];
    const left = `${selected ? paint('yellow', '▌') : ' '}  ${statusDot(run, t)} ${paint(selected ? 'bold' : 'reset', fit(r.script, 16))} `;
    const rest = Math.max(0, W - width(left) - 18);
    return left + paint('gray', fit(cmd, rest)) + ' ' + paint(run?.status === 'running' ? 'green' : 'red', fit(state, 16, 'right'));
  });
}

function logsView(s, W, H, t) {
  const runs = allRuns(s);
  if (runs.length === 0) return ['', paint('gray', '  No output yet. Run a script from Projects with enter.')];
  const sel = Math.min(s.sel.logs, runs.length - 1);
  const run = runs[sel];
  const title = `${statusDot(run, t)} ${paint('bold', `${run.project.name}:${run.script}`)}${paint('gray', `  ${sel + 1}/${runs.length}  ←→ switch`)}`;
  const lines = s.logs.get(run.key) || [];
  const body = lines.slice(-(H - 1)).map((l) => {
    const text = ' ' + fit(l.text, W - 2);
    return l.stream === 'err' ? paint('red', text) : l.stream === 'system' ? paint('gray', text) : text;
  });
  return [` ${title}`, ...body];
}

function networkView(s, W, H, t) {
  const out = [];
  const nets = s.networks;
  out.push(nets == null ? paint('gray', ` ${spinner(t)} Reading interfaces…`)
    : nets.length === 0 ? paint('yellow', '  No private network interface found.')
    : `  ${paint('gray', 'networks')}  ${nets.map((n) => `${n.cidr} ${paint('gray', `(${n.interface}, ${n.address})`)}`).join('   ')}`);
  out.push('');
  const scan = s.scan;
  if (!scan) {
    out.push(paint('gray', '  Press s to scan your local network for open dev ports (private ranges only).'));
    return out;
  }
  if (scan.running) {
    const secs = ((t - scan.startedAt) / 1000).toFixed(1);
    const p = scan.progress;
    const fraction = p ? p.done / p.total : null;
    out.push(`  ${paint('yellow', spinner(t))} Scanning ${paint('bold', scan.cidr || 'local network')}  ${paint('gray', `${secs}s`)}`);
    out.push(`  ${bar(fraction, Math.min(48, W - 24), t)}  ${p ? `${Math.round(fraction * 100)}%  ${p.found.length} with open ports` : ''}`);
    if (!p) return out;
    // One dot per address: checked addresses dim, addresses with open ports green.
    out.push('');
    const probed = Math.floor(p.done / p.perHost);
    const found = new Set(p.found);
    const perLine = Math.max(8, Math.min(64, W - 4));
    for (let start = 0; start < p.hosts && out.length < H; start += perLine) {
      let line = '  ';
      for (let i = start; i < Math.min(p.hosts, start + perLine); i++) {
        line += found.has(i) ? paint('green', '●') : i < probed ? paint('gray', '•') : paint('gray', '·');
      }
      out.push(line);
    }
    return out;
  }
  if (scan.error) {
    out.push(paint('red', `  ${scan.error}`));
    return out;
  }
  const hosts = scan.result.hosts;
  out.push(`  ${paint('green', '✓')} ${scan.result.cidr}  ${paint('gray', `${hosts.length} host(s) · ${scan.result.ms} ms · s to scan again`)}`);
  out.push(paint('gray', row([['HOST', 16], ['NAME', Math.max(8, W - 50)], ['PORTS', 28]], W)));
  const sel = Math.min(s.sel.network, hosts.length - 1);
  const view = windowed(hosts, sel, H - out.length);
  view.items.forEach((h, i) => out.push(row([[h.host, 16, 'cyan'], [h.hostname || '-', Math.max(8, W - 50)], [h.ports.join(', '), 28]], W, view.start + i === sel)));
  return out;
}

const HELP = [
  ['1-4  tab', 'switch tabs (or Tab / Shift+Tab)'],
  ['↑ ↓', 'move   PgUp PgDn Home End jump'],
  ['Ports', 'enter details · k stop owner (or its container) · o open in browser · c HTTP check · / search · f filter'],
  ['Projects', 'enter run / stop · r restart · l show output · i install · a add folder · x remove'],
  ['Logs', '← → switch script · enter run / stop'],
  ['Network', 's scan · o open first port'],
  ['w', 'open the web panel'],
  ['q', 'quit (stops the scripts this LocalHub started)'],
];

function helpView(s, W) {
  return ['', `  ${paint('bold', 'Keys')}`, '', ...HELP.map(([k, v]) => `  ${paint('yellow', fit(k, 10))} ${fit(v, W - 14)}`), '', paint('gray', '  Press any key to close.')];
}

const HINTS = {
  ports: [['↑↓', 'move'], ['enter', 'details'], ['k', 'stop'], ['o', 'open'], ['c', 'check'], ['/', 'search'], ['f', 'filter']],
  projects: [['↑↓', 'move'], ['enter', 'run/stop'], ['r', 'restart'], ['l', 'logs'], ['i', 'install'], ['a', 'add'], ['x', 'remove']],
  logs: [['←→', 'switch'], ['enter', 'run/stop']],
  network: [['s', 'scan'], ['↑↓', 'move'], ['o', 'open']],
};

function footer(s, W, t) {
  const rule = paint('gray', '─'.repeat(W));
  if (s.confirm) return [rule, ` ${paint('yellow', '?')} ${s.confirm.text} ${paint('gray', '[y/N]')}`];
  if (s.prompt) return [rule, ` ${paint('yellow', s.prompt.label)} ${s.prompt.value}${paint('yellow', Math.floor(t / 500) % 2 ? '▏' : ' ')}`];
  if (s.toast && t - s.toast.at < 4000) {
    const style = { ok: 'green', error: 'red', info: 'white' }[s.toast.kind];
    return [rule, ` ${paint(style, s.toast.kind === 'error' ? '✕' : s.toast.kind === 'ok' ? '✓' : '•')} ${fit(s.toast.text, W - 4)}`];
  }
  const filtered = s.tab === 'ports' && (s.filter || s.source !== 'all');
  const pairs = HINTS[s.tab].map(([k, v]) => (filtered && k === 'f' ? [k, `filter: ${s.source}${s.filter ? ` "${s.filter}"` : ''}`] : [k, v]));
  const tail = [['w', 'web'], ['?', 'help'], ['q', 'quit']];
  let used = width(tail.map(([k, v]) => `${k} ${v}`).join('  ')) + 2;
  const shown = [];
  for (const p of pairs) {
    const w = width(`${p[0]} ${p[1]}`) + 2;
    if (used + w > W) break;
    shown.push(p);
    used += w;
  }
  return [rule, ' ' + [...shown, ...tail].map(([k, v]) => `${paint('bold', k)} ${paint('gray', v)}`).join('  ')];
}

// Splash shown while the first data loads: the logo draws itself, the dot lands, the name types out.
function intro(s, W, H, t) {
  const e = t - s.introAt;
  const lines = Array(Math.max(0, Math.floor(H / 2) - 4)).fill('');
  for (let i = 0; i < 3; i++) lines.push(e > i * 90 ? center(e > 300 || i !== 1 ? logoLine(i) : paint('bold', LOGO[1].replace('●', ' ')), W) : '');
  const name = 'LocalHub'.slice(0, Math.max(0, Math.floor((e - 300) / 35)));
  lines.push('', center(paint('bold', name.padEnd(8)), W));
  lines.push(center(paint('gray', e > INTRO_MS && !s.ports ? `${spinner(t)} reading ports` : s.version), W));
  return lines.slice(0, H);
}

export const introDone = (s, t) => s.introAt == null || (t - s.introAt > INTRO_MS && s.ports != null);

const VIEWS = { ports: portsView, projects: projectsView, logs: logsView, network: networkView };

// W is one less than the terminal width, so a full line never triggers an automatic wrap.
export function frame(s, W, H, t) {
  if (!introDone(s, t)) return intro(s, W, H, t);
  const top = [...header(s, W), tabs(s, W)];
  const bottom = footer(s, W, t);
  const bodyH = Math.max(1, H - top.length - bottom.length);
  const body = (s.help ? helpView(s, W) : VIEWS[s.tab](s, W, bodyH, t)).slice(0, bodyH);
  while (body.length < bodyH) body.push('');
  // On narrow terminals a line that does not fit is cut (and loses its colours) rather than wrapped.
  return [...top, ...body, ...bottom].map((l) => (width(l) > W ? fit(l, W) : l));
}
