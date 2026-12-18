// Pure rendering for the terminal UI: state + size + time -> screen lines.
// No I/O here, so every screen can be tested with plain text (colours are off without a TTY).
import { paint, fit, width, spread, spinner, bar, formatBytes, formatUptime } from './term.js';
import { t as tr } from './i18n.js';
import { formView, paletteView } from './forms.js';

// The panel's pages, in its order and with its names (nav.*); output opens from Projects (l).
export const TABS = ['overview', 'projects', 'ports', 'network', 'shares', 'updates', 'settings'];
export const SOURCES = ['all', 'localhub', 'external', 'orphan', 'lan', 'docker', 'system'];
const sourceName = (x) => tr(`tui.source.${x}`);
const isSystem = (p) => ['system', 'service', 'self'].includes(p.source);
const onLan = (p) => p.exposed && !isSystem(p);
const SOURCE_STYLE = { localhub: 'green', self: 'accent', docker: 'accent', orphan: 'yellow', external: 'white', service: 'gray', system: 'gray' };
const LOGO = ['▀▀▀▀▀▀▀▀▀', ' ▀▄ ● ▄▀ ', '   ▀▄▀   '];
const INTRO_MS = 650;

export function initialState({ version, url, owned }) {
  return {
    version, url, owned, tab: 'overview', introAt: null,
    ports: null, projects: null, system: null, networks: null,
    sel: { overview: 0, ports: 0, projects: 0, logs: 0, network: 0, shares: 0, updates: 0, settings: 0 },
    shares: null, hub: null, form: null, palette: null,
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
    (!q || [p.port, p.name, p.project?.name, p.container?.name, p.label, p.note, p.cmd].some((v) => String(v ?? '').toLowerCase().includes(q))))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned)); // pinned first, otherwise as listed
}

export function projectRows(s) {
  const rows = [];
  for (const p of s.projects || []) {
    rows.push({ type: 'project', project: p });
    for (const script of Object.keys(p.scripts || {}).filter((x) => !p.hiddenScripts?.includes(x))) {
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
  const marker = selected ? paint('accent', '▌') : ' ';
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

function logoLine(i, dot = 'accent') {
  if (i !== 1) return paint('bold', LOGO[i]);
  const [a, b] = LOGO[1].split('●');
  return paint('bold', a) + paint(dot, '●') + paint('bold', b);
}

// The top bar, as in the panel: the logo and version, then every project as a tab with its state
// and port; on the right where the panel is (or an update, or an older LocalHub, which matter more).
function header(s, W) {
  const brand = ` ${paint('bold', '▼ LocalHub')} ${paint('gray', `v${s.version}`)}  `;
  const right = s.otherVersion ? paint('yellow', `⚠ ${tr('tui.oldHub', { version: s.otherVersion, current: s.version })} `)
    : s.updates?.installed ? paint('accent', `↑ ${tr('tui.updateInstalled', { version: s.updates.installed })} `)
      : s.updates?.available ? paint('accent', `↑ ${tr('tui.updateAvailable', { version: s.updates.latest })} `)
        : `${paint('gray', tr(s.owned ? 'tui.web' : 'tui.attached'))} ${paint('accent', s.url)} `;
  // Running projects first, as in the panel's top bar; as many as fit.
  const projects = [...(s.projects || [])].sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)));
  let chips = '';
  const room = W - width(brand) - width(right) - 2;
  for (const p of projects) {
    const run = p.runs.find((r) => r.status === 'running');
    const port = run && (run.logPort || p.lastPort);
    const chip = `${projectDot(p)} ${p.name}${port ? paint('gray', ` :${port}`) : ''}  `;
    if (width(chips + chip) > room) break;
    chips += chip;
  }
  const left = brand + chips;
  return [spread(width(left) > W - width(right) - 1 ? fit(left, Math.max(0, W - width(right) - 1)) : left, right, W)];
}

const isRunning = (p) => p.runs.some((r) => r.status === 'running');
// A project's state as one dot: running green, failed red, otherwise gray (as in the panel).
function projectDot(p) {
  if (isRunning(p)) return paint('green', '●');
  if (p.runs.some(failed)) return paint('red', '●');
  return paint('gray', '○');
}

// The pages, numbered, with what runs and what the computer does on the right.
function tabs(s, W) {
  const current = s.tab === 'logs' ? 'projects' : s.tab;
  const parts = TABS.map((tab, i) => {
    const label = ` ${i + 1} ${tr(`nav.${tab}`)} `;
    return tab === current ? paint(['bold', 'accent', 'underline'], label) : paint('gray', label);
  });
  const running = allRuns(s).filter((r) => r.status === 'running').length;
  const total = (s.projects || []).length;
  const sys = s.system;
  const mem = sys ? Math.round((1 - sys.memory.free / sys.memory.total) * 100) : null;
  const line = ' ' + parts.join('');
  // As much of the counters as fits: all of them, then the machine only, then nothing.
  const full = [`${running}/${total} ${tr('overview.health.running').toLowerCase()}`, sys && `cpu ${sys.cpu ?? '-'}%`, sys && `mem ${mem}%`].filter(Boolean);
  for (const parts of [full, full.slice(1)]) {
    const stats = paint('gray', parts.join(' · ')) + ' ';
    if (parts.length && width(line) + width(stats) + 1 <= W) return spread(line, stats, W);
  }
  return line;
}

// A pane with a border and a title; lines are fitted to its inside.
function framed(title, lines, w, h, active) {
  const c = (x) => paint(active ? 'accent' : 'gray', x);
  const label = ` ${fit(title, Math.max(1, w - 6)).trimEnd()} `;
  const out = [c('┌─') + paint(active ? 'bold' : 'gray', label) + c('─'.repeat(Math.max(0, w - 3 - width(label))) + '┐')];
  const inner = w - 4;
  for (let i = 0; i < h - 2; i++) {
    const l = lines[i] ?? '';
    const fitted = width(l) > inner ? fit(l, inner) : l + ' '.repeat(inner - width(l));
    out.push(`${c('│')} ${fitted} ${c('│')}`);
  }
  out.push(c(`└${'─'.repeat(w - 2)}┘`));
  return out;
}

// Values as block characters, the newest on the right: a chart that fits in a terminal line.
export function blocks(values, n, max = 0) {
  const v = values.slice(-n);
  const top = Math.max(max, ...v, 1);
  return ' '.repeat(Math.max(0, n - v.length)) + v.map((x) => ' ▁▂▃▄▅▆▇█'[Math.min(8, Math.round((x / top) * 8))]).join('');
}

// ---------- tabs ----------

function portsView(s, W, H, t, { pane = false } = {}) {
  if (!s.ports) return [paint('gray', ` ${spinner(t)} ${tr('tui.readingPorts')}`)];
  const list = visiblePorts(s);
  // With a details pane beside the list, the details are there, not under the list.
  const detailH = !pane && s.detail && list.length ? 6 : 0;
  const wide = W >= 74;
  // Narrow (a pane): port, process, project, LAN and source; the rest is in the details pane.
  const flex = Math.max(8, W - (wide ? 74 : 46));
  const col = (k) => tr(`tui.col.${k}`);
  const cols = (cells) => cells.filter((c, i) => wide || [0, 1, 3, 4, 5].includes(i));
  const head = row(cols([[col('port'), 6, null, 'right'], [col('process'), 16], [col('pid'), 7, null, 'right'], [col('project'), flex], [col('net'), 3], [col('source'), 14], [col('uptime'), 7, null, 'right'], [col('memory'), 8, null, 'right']]), W);
  const out = [paint('gray', head)];
  if (list.length === 0) {
    out.push(paint('gray', `  ${tr(s.filter || s.source !== 'all' ? 'tui.noMatch' : 'tui.noPorts')}`));
    return out;
  }
  const sel = Math.min(s.sel.ports, list.length - 1);
  const view = windowed(list, sel, H - 1 - detailH);
  view.items.forEach((p, i) => {
    const note = p.label || p.project?.name || (p.container ? `${p.container.name} (${p.container.image})` : '');
    const source = sourceName(p.source) + (p.stale ? ` · ${tr('tui.stale')}` : '') + (p.userProtected ? ' ⚑' : '');
    out.push(row(cols([
      [`${p.pinned ? '★' : ''}${p.port}`, 6, 'accent', 'right'], [p.name ?? '-', 16], [p.pid ?? '-', 7, 'gray', 'right'], [note, flex], [onLan(p) ? 'LAN' : '', 3, 'yellow'],
      [source, 14, SOURCE_STYLE[p.source]], [formatUptime(p.uptime), 7, 'gray', 'right'], [formatBytes(p.memory), 8, 'gray', 'right'],
    ]), W, view.start + i === sel));
  });
  if (detailH) {
    while (out.length < H - detailH) out.push('');
    out.push(paint('gray', ` ${'╌'.repeat(W - 2)}`), ...portDetail(list[sel], W));
  }
  return out;
}

function portDetail(p, W) {
  const line = (k, v) => ` ${paint('gray', fit(tr(`tui.detail.${k}`), 11))}${fit(v ?? '-', W - 13)}`;
  return [
    line('command', p.cmd),
    line('process', `${tr('tui.pidParent', { pid: p.pid ?? '?', ppid: p.ppid ?? '?' })}  ${p.protected ? tr('tui.protected', { reason: p.protected }) : p.userProtected ? tr('tui.userProtected') : ''}${p.note ? `  · ${p.note}` : ''}`),
    line('address', (p.url ? `${p.url}   ` : '') + p.addresses.map((a) => `${a}:${p.port}`).join('  ') + (onLan(p) ? `   ${tr('tui.reachable')}` : '')),
    line(p.container ? 'container' : 'project', p.container ? `${p.container.name}  ${p.container.image}  ${p.container.id.slice(0, 12)}` : p.project ? `${p.project.name}  ${p.project.path ?? ''}` : null),
    line('started', p.run ? tr('tui.byLocalHub', { script: p.run.script }) : sourceName(p.source)),
  ];
}

// The right pane of Ports: everything about the selected port.
function portSide(s, W) {
  const list = visiblePorts(s);
  const p = list[Math.min(s.sel.ports, list.length - 1)];
  if (!p) return [];
  const line = (k, v) => ` ${paint('gray', fit(tr(`tui.detail.${k}`), 11))}${fit(v ?? '-', W - 13)}`;
  return [
    ` ${paint(['bold', 'accent'], `:${p.port}`)}  ${paint('bold', p.name ?? '-')}  ${paint(SOURCE_STYLE[p.source] ?? 'white', sourceName(p.source))}`, '',
    ...portDetail(p, W),
    line('uptime', formatUptime(p.uptime)), line('memory', formatBytes(p.memory)),
  ];
}

// The right pane of Projects: the project of the selected script, with what it uses.
function projectSide(s, W, H, t) {
  const rows = scriptRows(s);
  const r = rows[Math.min(s.sel.projects, rows.length - 1)];
  if (!r) return [];
  const p = r.project;
  const u = p.usage || { cpu: 0, mem: 0, history: [] };
  const line = (k, v) => ` ${paint('gray', fit(tr(`tui.detail.${k}`), 11))}${fit(v ?? '-', W - 13)}`;
  const run = r.run;
  const lines = s.logs.get(run?.key) || [];
  const out = [
    ` ${paint('bold', p.name)}  ${[p.framework, p.branch && `⎇ ${p.branch}`].filter(Boolean).map((x) => paint('gray', x)).join('  ')}`, '',
    line('project', p.path), line('address', p.url), line('manager', (p.kinds?.includes('node') && p.pm) || p.kind),
    line('script', `${r.script}  ${run?.status === 'running' ? paint('green', tr('tui.runningCount', { count: 1 })) : failed(run) ? paint('red', tr('tui.exit', { code: run.exitCode })) : ''}`),
    '',
    ` ${paint('gray', fit('cpu', 11))}${paint('accent', blocks(u.history.map((x) => x.cpu), Math.max(8, W - 24), 5))} ${String(u.cpu).padStart(5)}%`,
    ` ${paint('gray', fit(tr('tui.detail.memory'), 11))}${paint('accent', blocks(u.history.map((x) => x.mem), Math.max(8, W - 24), Math.max(0, ...u.history.map((x) => x.mem)) * 1.5))} ${formatBytes(u.mem).padStart(6)}`,
  ];
  if (lines.length) out.push('', paint('gray', ` ${tr('tui.tab.logs')}`), ...lines.slice(-(H - out.length - 2)).map((l) => ` ${l.stream === 'err' ? paint('red', fit(l.text, W - 2)) : fit(l.text, W - 2)}`));
  return out;
}

// Ports and Projects: a list and, when there is room, its details beside it. The rest: one pane.
function body(s, W, H, t) {
  const title = s.tab === 'logs' ? tr('tui.tab.logs') : tr(`nav.${s.tab}`);
  const side = { ports: portSide, projects: projectSide }[s.tab];
  if (side && W >= 100) {
    const lw = Math.floor(W * 0.56);
    const rw = W - lw - 1;
    const left = framed(title, VIEWS[s.tab](s, lw - 4, H - 2, t, { pane: true }), lw, H, true);
    const right = framed(tr('tui.details'), side(s, rw - 4, H - 2, t), rw, H, false);
    return left.map((l, i) => `${l} ${right[i]}`);
  }
  return framed(title, VIEWS[s.tab](s, W - 4, H - 2, t), W, H, true);
}

function projectsView(s, W, H, t) {
  if (!s.projects) return [paint('gray', ` ${spinner(t)} ${tr('tui.loadingProjects')}`)];
  // Projects LocalHub found by itself (running dev servers, code folders); A adds them.
  const found = s.suggestions || [];
  const sug = found.length ? [` ${paint('yellow', '★')} ${tr('tui.suggested', { count: found.length })}`] : [];
  if (s.projects.length === 0) {
    if (!found.length) return ['', paint('gray', `  ${tr('tui.noProjects')}`)];
    const nameW = Math.min(24, Math.max(8, W - 40));
    return ['', ...sug, '', ...found.slice(0, H - 3).map((f) => `   ${paint('bold', fit(f.name, nameW))} ${paint('green', fit(f.port ? tr('tui.suggestedRunning', { port: f.port }) : '', 14))} ${paint('gray', fit(f.path, Math.max(8, W - nameW - 20)))}`)];
  }
  const rows = projectRows(s);
  const scripts = rows.filter((r) => r.type === 'script');
  const selRow = scripts[Math.min(s.sel.projects, scripts.length - 1)];
  const view = windowed(rows, rows.indexOf(selRow), H - sug.length);
  return [...sug, ...view.items.map((r) => {
    if (r.type === 'project') {
      const p = r.project;
      const warn = p.needsInstall ? paint('yellow', `  ⚠ ${p.needsInstall} (${tr('tui.installHint')})`) : '';
      const missing = p.exists === false ? paint('red', `  ${tr('tui.folderMissing')}`) : '';
      const url = p.url ? `${paint('accent', p.url)}  ` : '';
      return ` ${paint('bold', p.name)}  ${url}${paint('gray', `${(p.kinds?.includes('node') && p.pm) || p.kind || '-'}  ${p.path}`)}${warn}${missing}`;
    }
    const run = r.run;
    const port = run?.status === 'running' && (run.logPort || r.project.lastPort);
    const state = run?.status === 'running' ? `${port ? `:${port}  ` : ''}${formatUptime(Math.round((t - run.startedAt) / 1000))}`
      : failed(run) ? tr('tui.exit', { code: run.exitCode }) : '';
    const selected = r === selRow;
    const cmd = r.project.scripts[r.script];
    const left = `${selected ? paint('accent', '▌') : ' '}  ${statusDot(run, t)} ${paint(selected ? 'bold' : 'reset', fit(r.script, 16))} `;
    const rest = Math.max(0, W - width(left) - 18);
    return left + paint('gray', fit(cmd, rest)) + ' ' + paint(run?.status === 'running' ? 'green' : 'red', fit(state, 16, 'right'));
  })];
}

function logsView(s, W, H, t) {
  const runs = allRuns(s);
  if (runs.length === 0) return ['', paint('gray', `  ${tr('tui.noOutput')}`)];
  const sel = Math.min(s.sel.logs, runs.length - 1);
  const run = runs[sel];
  const title = `${statusDot(run, t)} ${paint('bold', `${run.project.name}:${run.script}`)}${paint('gray', `  ${sel + 1}/${runs.length}  ←→ ${tr('tui.hint.switch')}`)}`;
  const lines = s.logs.get(run.key) || [];
  const body = lines.slice(-(H - 1)).map((l) => {
    const text = ' ' + fit(l.text, W - 2);
    return l.stream === 'err' ? paint('red', text) : l.stream === 'system' ? paint('gray', text) : text;
  });
  return [` ${title}`, ...body];
}

// ---------- Overview (as in the panel) ----------

// The projects of the Overview table, busiest first.
export function overviewRows(s) {
  return [...(s.projects || [])].sort((a, b) => (b.usage?.cpu ?? 0) - (a.usage?.cpu ?? 0) || Number(isRunning(b)) - Number(isRunning(a)) || a.name.localeCompare(b.name));
}

function overviewView(s, W, H, t) {
  if (!s.projects || !s.system) return [paint('gray', ` ${spinner(t)} ${tr('status.loading')}`)];
  const sys = s.system;
  const projects = s.projects;
  const running = projects.filter(isRunning).length;
  const failing = projects.filter((p) => p.runs.some(failed)).length;
  const orphans = (s.ports || []).filter((p) => p.source === 'orphan').length;
  const mem = sys.memory.total - sys.memory.free;
  // Health, as the panel's first card: one line that says whether everything is fine.
  const health = failing ? paint(['bold', 'red'], `● ${tr('overview.health.failing', { count: failing })}`)
    : orphans ? paint(['bold', 'yellow'], `● ${tr('overview.health.orphans', { count: orphans })}`)
      : paint(['bold', 'green'], `● ${tr('overview.health.ok')}`);
  const fact = (label, value) => `${paint('gray', label.toLocaleUpperCase())} ${paint('bold', value)}`;
  const out = [
    ` ${health}  ${paint('gray', tr('overview.health.sub', { count: projects.length, ports: (s.ports || []).length }))}`,
    ` ${[fact(tr('overview.health.running'), `${running}/${projects.length}`), fact(tr('system.cpu'), `${sys.cpu ?? '-'}%`), fact(tr('system.memory'), formatBytes(mem)), fact(tr('overview.health.problems'), String(failing))].join('   ')}`,
    '',
  ];
  // The four meters: CPU, memory, disk and the dev servers, each with its last 10 minutes.
  const hist = sys.history || [];
  const cw = Math.max(8, Math.floor((W - 6) / 4) - 2);
  const meter = (label, value, chart) => [paint('gray', fit(label, cw)), paint('bold', fit(value, cw)), chart ? paint('accent', blocks(chart.values, cw, chart.max)) : ' '.repeat(cw)];
  const cells = [
    meter(sys.cores ? tr('overview.metric.cpu', { count: sys.cores }) : tr('system.cpu'), `${sys.cpu ?? '-'}%`, { values: hist.map((x) => x.cpu ?? 0), max: 100 }),
    meter(tr('system.memory'), `${Math.round((mem / sys.memory.total) * 100)}%  ${formatBytes(mem)}`, { values: hist.map((x) => x.mem), max: sys.memory.total }),
    meter(tr('system.disk'), sys.disk ? `${Math.round((1 - sys.disk.free / sys.disk.total) * 100)}%  ${formatBytes(sys.disk.total - sys.disk.free)}` : '-', null),
    meter(tr('overview.metric.dev'), formatBytes(projects.reduce((n, p) => n + (p.usage?.mem ?? 0), 0)), { values: (sys.dev || []).map((x) => x.mem ?? 0), max: 0 }),
  ];
  for (let i = 0; i < 3; i++) out.push(' ' + cells.map((c) => c[i]).join(paint('gray', ' │ ')));
  out.push('');
  // Every project: where it runs, what it uses, its last 10 minutes and its state.
  const nameW = Math.max(10, W - 66);
  // Column names as in the terminal UI's other tables: short and in capitals.
  const head = (k) => tr(k).toLocaleUpperCase();
  out.push(paint('gray', row([[head('tui.col.project'), nameW], [head('tui.col.port'), 6, null, 'right'], [head('tui.col.uptime'), 8, null, 'right'], [head('overview.col.cpu'), 5, null, 'right'], [head('tui.col.memory'), 8, null, 'right'], [head('overview.col.trend'), 12], [head('overview.col.state'), 14]], W)));
  const list = overviewRows(s);
  if (!list.length) return [...out, paint('gray', `  ${tr('tui.noProjects')}`)];
  const sel = Math.min(s.sel.overview, list.length - 1);
  const view = windowed(list, sel, Math.max(1, H - out.length));
  view.items.forEach((p, i) => {
    const run = p.runs.find((r) => r.status === 'running');
    const port = run ? run.logPort || p.lastPort : null;
    const bad = p.runs.find(failed);
    const state = run ? [tr('status.running'), 'green'] : bad ? [tr('status.exitedCode', { code: bad.exitCode }), 'red'] : [tr('status.stopped'), 'gray'];
    const name = `${p.name}${p.framework ? `  ${p.framework}` : ''}`;
    out.push(row([[name, nameW], [port ? String(port) : '-', 6, 'accent', 'right'], [run ? formatUptime(Math.round((t - run.startedAt) / 1000)) : '-', 8, 'gray', 'right'],
      [run ? `${p.usage?.cpu ?? 0}%` : '-', 5, null, 'right'], [run ? formatBytes(p.usage?.mem) : '-', 8, 'gray', 'right'],
      [blocks((p.usage?.history || []).map((x) => x.cpu), 12, 5), 12, 'accent'], [`● ${state[0]}`, 14, state[1]]], W, view.start + i === sel));
  });
  return out;
}

// ---------- Updates (as in the panel) ----------

function updatesView(s, W, H) {
  const u = s.updates;
  if (!u) return [paint('gray', `  ${tr('status.loading')}`)];
  const out = [
    ` ${paint('bold', `LocalHub v${u.current}`)}`,
    ` ${u.installed ? paint('accent', tr('updates.installed', { version: u.installed }))
      : u.available ? paint('accent', tr('updates.available', { version: u.latest })) + paint('gray', `  U ${tr('updates.updateNow')}`)
        : u.checks === false ? paint('gray', tr('updates.checksOff')) : tr('updates.latestInstalled')}`,
    ` ${paint('gray', fit(tr(u.autoUpdate ? 'updates.autoOn' : 'updates.autoOff'), W - 2))}`,
    '',
    ` ${paint('bold', tr('updates.history'))}`,
  ];
  // Every release, newest first, with its sections; ↑↓ scrolls.
  const notes = [];
  for (const r of u.releases || []) {
    notes.push(` ${paint(['bold', 'accent'], `v${r.version}`)}  ${paint('gray', r.date ?? '')}${r.version === u.current ? `  ${paint('green', tr('updates.current'))}` : ''}`);
    for (const sec of r.sections) {
      notes.push(`   ${paint('gray', tr(`updates.section.${sec.title.toLowerCase()}`))}`);
      for (const item of sec.items) notes.push(`   ${'  '.repeat(item.level)}• ${fit(item.text.replace(/\*\*|`/g, ''), W - 8 - item.level * 2)}`);
    }
    notes.push('');
  }
  const room = Math.max(1, H - out.length);
  const start = Math.min(s.sel.updates, Math.max(0, notes.length - room));
  return [...out, ...notes.slice(start, start + room)];
}

function networkView(s, W, H, t) {
  const out = [];
  const nets = s.networks;
  out.push(nets == null ? paint('gray', ` ${spinner(t)} ${tr('tui.readingInterfaces')}`)
    : nets.length === 0 ? paint('yellow', `  ${tr('tui.noInterface')}`)
    : `  ${paint('gray', tr('tui.networks'))}  ${nets.map((n) => `${n.cidr} ${paint('gray', `(${n.interface}, ${n.address})`)}`).join('   ')}`);
  out.push('');
  const scan = s.scan;
  if (!scan) {
    out.push(paint('gray', `  ${tr('tui.scanHint')}`));
    return out;
  }
  if (scan.running) {
    const secs = ((t - scan.startedAt) / 1000).toFixed(1);
    const p = scan.progress;
    const fraction = p ? p.done / p.total : null;
    out.push(`  ${paint('accent', spinner(t))} ${tr('tui.scanning', { cidr: paint('bold', scan.cidr || tr('tui.localNetwork')) })}  ${paint('gray', `${secs}s`)}`);
    out.push(`  ${bar(fraction, Math.min(48, W - 24), t)}  ${p ? `${Math.round(fraction * 100)}%  ${tr('tui.withOpenPorts', { count: p.found.length })}` : ''}`);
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
  out.push(`  ${paint('green', '✓')} ${scan.result.cidr}  ${paint('gray', tr('tui.scanDone', { count: hosts.length, ms: scan.result.ms }))}`);
  out.push(paint('gray', row([[tr('tui.col.host'), 16], [tr('tui.col.name'), Math.max(8, W - 50)], [tr('tui.col.ports'), 28]], W)));
  const sel = Math.min(s.sel.network, hosts.length - 1);
  const view = windowed(hosts, sel, H - out.length);
  view.items.forEach((h, i) => out.push(row([[h.host, 16, 'accent'], [h.hostname || '-', Math.max(8, W - 50)], [h.ports.join(', '), 28]], W, view.start + i === sel)));
  return out;
}

const HELP = [['1-7  Tab', 'tabs'], ['U', 'update'], ['↑ ↓', 'move'], [': Ctrl+K', 'palette'], ['ports'], ['* ! n h', 'portKeys'], ['overview'], ['projects'], ['s', 'projectSettings'], ['A', 'suggest'], ['S', 'share'], ['logs'], ['network'], ['shares'], ['settings'], ['L', 'lang'], ['w', 'web'], ['q', 'quit']];

function helpView(s, W) {
  const rows = HELP.map(([k, id = k]) => [k === id ? (TABS.includes(k) ? tr(`nav.${k}`) : tr(`tui.tab.${k}`)) : k, tr(`tui.help.${id}`)]);
  return ['', `  ${paint('bold', tr('tui.keys'))}`, '', ...rows.map(([k, v]) => `  ${paint('accent', fit(k, 12))} ${fit(v, W - 16)}`), '', paint('gray', `  ${tr('tui.closeHelp')}`)];
}

function qrView(s, W) {
  const { text, lines = [] } = s.qr;
  return ['', `  ${paint('bold', fit(text, W - 4))}`, '', ...lines.map((l) => center(l, W)), '', paint('gray', `  ${tr('tui.closeHelp')}`)];
}

// Shares: what is shared over Cloudflare Tunnel, with time left and requests.
function sharesView(s, W, H, t) {
  const info = s.shares;
  if (!info) return [paint('gray', ` ${spinner(t)} ${tr('tui.loadingShares')}`)];
  if (!info.cloudflared) {
    return info.canDownload ? ['', `  ${paint('bold', tr('shares.needModule'))}`, `  ${fit(tr('shares.needModuleText'), W - 4)}`, '', `  ${paint('accent', 'n')} ${tr('tui.downloadKey')}`]
      : ['', `  ${paint('yellow', tr('tui.noCloudflared'))}`, `  ${paint('bold', info.installHint)}`];
  }
  if (!info.shares.length) return ['', paint('gray', `  ${tr('tui.noShares')}`)];
  const sel = Math.min(s.sel.shares, info.shares.length - 1);
  const out = [];
  info.shares.forEach((x, i) => {
    const left = x.expiresAt ? formatUptime(Math.max(0, Math.round((x.expiresAt - t) / 1000))) : '∞';
    out.push(row([[x.name, 18], [x.url, Math.max(10, W - 62), 'accent'], [x.password ? `pw ${x.password}` : '', 16], [left, 10, 'gray'], [tr('tui.requests', { count: x.stats.requests }), 12, 'gray', 'right']], W, i === sel));
  });
  const x = info.shares[sel];
  if (x?.stats.recent.length) {
    out.push('', paint('gray', ` ${tr('tui.recentRequests')}`));
    for (const r of x.stats.recent.slice(0, Math.max(0, H - out.length))) out.push(paint('gray', `   ${new Date(r.t).toLocaleTimeString()}  ${fit(r.method, 6)} ${fit(String(r.status), 4)} ${fit(r.path, W - 30)}`));
  }
  return out;
}

// LocalHub's own settings (as in the panel's Settings page) and the tunnel token.
export const SETTING_ROWS = ['autoUpdate', 'agentsReadOnly', 'startAtLogin', 'gatewayPorts', 'staleHours', 'logLines', 'scanPorts', 'tunnelToken'];
function settingsView(s, W) {
  const h = s.hub;
  if (!h) return [paint('gray', `  ${tr('tui.loadingSettings')}`)];
  const sel = Math.min(s.sel.settings, SETTING_ROWS.length - 1);
  const value = (k) => (k === 'tunnelToken' ? (s.shares?.token ? tr('tui.tokenSaved') : tr('tui.tokenNone'))
    : typeof h[k] === 'boolean' ? (h[k] ? paint('green', `[x] ${tr('tui.form.on')}`) : paint('gray', `[ ] ${tr('tui.form.off')}`))
    : Array.isArray(h[k]) ? h[k].join(', ') : String(h[k]));
  return ['', ...SETTING_ROWS.map((k, i) => `${i === sel ? paint('accent', ' ▌') : '  '}${paint(i === sel ? 'bold' : 'reset', fit(tr(`tui.setting.${k}`), 34))} ${fit(value(k), Math.max(8, W - 40))}`),
    '', paint('gray', `  ${tr('tui.settingsNote')}`)];
}

const HINTS = {
  ports: [['↑↓', 'move'], ['enter', 'details'], ['k', 'stop'], ['o', 'open'], ['S', 'share'], ['p', 'phone'], ['*', 'pin'], ['!', 'protect'], ['c', 'check'], ['/', 'search'], ['f', 'filter']],
  projects: [['↑↓', 'move'], ['enter', 'runStop'], ['s', 'settings'], ['S', 'share'], ['o', 'open'], ['p', 'phone'], ['r', 'restart'], ['l', 'logs'], ['i', 'install'], ['A', 'together'], ['a', 'add'], ['x', 'remove']],
  overview: [['↑↓', 'move'], ['enter', 'runStop'], ['l', 'logs'], ['A', 'together']],
  logs: [['←→', 'switch'], ['enter', 'runStop'], ['esc', 'back']],
  updates: [['U', 'update'], ['↑↓', 'move']],
  network: [['s', 'scan'], ['↑↓', 'move'], ['o', 'open']],
  shares: [['n', 'newShare'], ['x', 'stopShare'], ['o', 'open'], ['↑↓', 'move']],
  settings: [['↑↓', 'move'], ['enter', 'change']],
};

function footer(s, W, t) {
  if (s.confirm) return [` ${paint('yellow', '?')} ${s.confirm.text} ${paint('gray', '[y/N]')}`];
  if (s.prompt) return [` ${paint('yellow', s.prompt.label)} ${s.prompt.secret ? '•'.repeat(Math.min(24, s.prompt.value.length)) : s.prompt.value}${paint('yellow', Math.floor(t / 500) % 2 ? '▏' : ' ')}`];
  if (s.toast && t - s.toast.at < 4000) {
    const style = { ok: 'green', error: 'red', info: 'white' }[s.toast.kind];
    return [` ${paint(style, s.toast.kind === 'error' ? '✕' : s.toast.kind === 'ok' ? '✓' : '•')} ${fit(s.toast.text, W - 4)}`];
  }
  const filtered = s.tab === 'ports' && (s.filter || s.source !== 'all');
  const pairs = HINTS[s.tab].map(([k, v]) => (filtered && k === 'f' ? [k, tr('tui.filterOn', { name: s.source === 'all' ? tr('tui.source.all') : sourceName(s.source) }) + (s.filter ? ` "${s.filter}"` : '')] : [k, tr(`tui.hint.${v}`)]));
  const tail = [[':', tr('tui.hint.palette')], ['?', tr('tui.hint.help')], ['q', tr('tui.hint.quit')]];
  let used = width(tail.map(([k, v]) => `${k} ${v}`).join('  ')) + 2;
  const shown = [];
  for (const p of pairs) {
    const w = width(`${p[0]} ${p[1]}`) + 2;
    if (used + w > W) break;
    shown.push(p);
    used += w;
  }
  return [' ' + [...shown, ...tail].map(([k, v]) => `${paint('bold', k)} ${paint('gray', v)}`).join('  ')];
}

// Splash shown while the first data loads: the logo draws itself, the dot lands, the name types out.
function intro(s, W, H, t) {
  const e = t - s.introAt;
  const lines = Array(Math.max(0, Math.floor(H / 2) - 4)).fill('');
  for (let i = 0; i < 3; i++) lines.push(e > i * 90 ? center(e > 300 || i !== 1 ? logoLine(i) : paint('bold', LOGO[1].replace('●', ' ')), W) : '');
  const name = 'LocalHub'.slice(0, Math.max(0, Math.floor((e - 300) / 35)));
  lines.push('', center(paint('bold', name.padEnd(8)), W));
  lines.push(center(paint('gray', e > INTRO_MS && !s.ports ? `${spinner(t)} ${tr('tui.readingPorts')}` : s.version), W));
  return lines.slice(0, H);
}

export const introDone = (s, t) => s.introAt == null || (t - s.introAt > INTRO_MS && s.ports != null);

const VIEWS = { overview: overviewView, ports: portsView, projects: projectsView, logs: logsView, network: networkView, shares: sharesView, updates: updatesView, settings: settingsView };

// W is one less than the terminal width, so a full line never triggers an automatic wrap.
export function frame(s, W, H, t) {
  if (!introDone(s, t)) return intro(s, W, H, t);
  const top = [...header(s, W), tabs(s, W)];
  const bottom = footer(s, W, t);
  const bodyH = Math.max(1, H - top.length - bottom.length);
  const overlay = s.palette ? paletteView(s.palette, W - 4, bodyH - 2) : s.form ? formView(s.form, W - 4, bodyH - 2) : s.qr ? qrView(s, W - 4) : s.help ? helpView(s, W - 4) : null;
  const main = (overlay ? framed(s.form?.title ?? (s.palette ? tr('tui.hint.palette') : s.help ? tr('tui.keys') : ''), overlay, W, bodyH, true) : body(s, W, bodyH, t)).slice(0, bodyH);
  while (main.length < bodyH) main.push('');
  // On narrow terminals a line that does not fit is cut (and loses its colours) rather than wrapped.
  return [...top, ...main, ...bottom].map((l) => (width(l) > W ? fit(l, W) : l));
}
