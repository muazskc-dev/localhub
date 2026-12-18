/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, copyText, dot, el, icon, iconButton, isSystem, keepFocus, pageHead, projectById, spark, state, toast } from './core.js';
import { mainPort, runScript, stopAllScripts, stopScript } from './projects.js';
import { killMany } from './ports.js';
import { openLog } from './dock.js';
import { loadShares } from './shares.js';
import { openProject, projectState } from './sidebar.js';
import { selectPage } from '../app.js';

// ---------- overview: the state of every project and of this computer, at a glance ----------

const PAGE_SIZE = 8;
const pct = (n) => (n == null ? '—' : fmtNum(n / 100, { style: 'percent', maximumFractionDigits: n < 10 && n % 1 ? 1 : 0 }));

export function renderOverview() {
  const page = $('page-overview');
  // What the configuration card reads; each loads once.
  if (state.hubSettings === undefined) {
    state.hubSettings = null;
    api('GET', '/api/settings').then((r) => { state.hubSettings = r.settings; renderOverview(); }).catch(() => {});
  }
  if (state.shares === undefined) {
    state.shares = null;
    loadShares().then(() => state.page === 'overview' && renderOverview());
  }
  keepFocus(page, () => page.replaceChildren(...[
    pageHead(t('overview.title'), t('overview.lede')),
    healthCard(),
    metrics(),
    projectTable(),
    failuresCard(),
    el('div', { class: 'split' }, activityCard(), configCard()),
  ].filter(Boolean))); // replaceChildren would print a null as text
}

// One line that says whether everything is fine, with the numbers behind it.
function healthCard() {
  const projects = state.projects || [];
  const ports = (state.ports || []).filter((p) => !isSystem(p));
  const orphans = ports.filter((p) => p.source === 'orphan' && !p.protected);
  const running = projects.filter((p) => projectState(p) === 'running').length;
  const failing = state.failures.length;
  const s = state.system;
  const tone = failing ? 'red' : orphans.length ? 'amber' : 'green';
  const title = failing ? t('overview.health.failing', { count: failing }) : orphans.length ? t('overview.health.orphans', { count: orphans.length }) : t('overview.health.ok');
  const fact = (label, value, go) => el('button', { type: 'button', class: 'fact', on: { click: go } }, el('span', { class: 'caps', text: label }), el('span', { class: 'fact-value mono', text: value }));
  return el('section', { class: 'card health', 'data-tone': tone, 'aria-labelledby': 'ov-health' },
    el('div', { class: 'health-main' },
      el('h3', { id: 'ov-health', class: 'health-title' }, dot(tone), title),
      el('p', { class: 'small muted', text: t('overview.health.sub', { count: projects.length, ports: ports.length }) })),
    el('div', { class: 'facts' },
      fact(t('overview.health.running'), state.projects ? `${fmtNum(running)}/${fmtNum(projects.length)}` : '—', () => { state.projectFilter = 'running'; selectPage('projects'); }),
      fact(t('system.cpu'), s ? pct(s.cpu) : '—', () => {}),
      fact(t('system.memory'), s ? fmtBytes(s.memory.total - s.memory.free) : '—', () => {}),
      fact(t('overview.health.problems'), fmtNum(failing + orphans.length), () => { if (orphans.length && !failing) { state.portFilter = 'orphan'; selectPage('ports'); } })),
    el('div', { class: 'actions-bar' },
      button(t('overview.stopAll', { count: running }), stopAllScripts, { iconName: 'stop', disabled: !running }),
      button(t('overview.cleanOrphans', { count: orphans.length }), () => killMany(orphans, 'orphans'), { iconName: 'broom', disabled: !orphans.length }),
      button(t('network.scan'), () => selectPage('network'), { iconName: 'wifi' })));
}

// CPU, memory, disk and the dev servers, each with the last 10 minutes.
function metrics() {
  const s = state.system;
  const h = s?.history || [];
  const cpuSeries = h.map((x) => x.cpu ?? 0);
  const peak = h.reduce((m, x) => ((x.cpu ?? 0) > (m?.cpu ?? -1) ? x : m), null);
  const avg = cpuSeries.length ? cpuSeries.reduce((a, b) => a + b, 0) / cpuSeries.length : null;
  const mem = s ? s.memory.total - s.memory.free : 0;
  const disk = s?.disk ? s.disk.total - s.disk.free : 0;
  const dev = s?.dev || [];
  const projectsWithUse = (state.projects || []).filter((p) => p.usage?.running).length;
  const metric = (label, value, sub, chart) => el('div', { class: 'metric' },
    el('span', { class: 'caps', text: label }), el('span', { class: 'metric-value mono', text: value }), el('span', { class: 'metric-sub small muted', text: sub }), chart);
  const bar = (part, whole) => {
    const fill = el('span');
    fill.style.width = `${whole ? Math.min(100, (part / whole) * 100) : 0}%`;
    return el('div', { class: 'metric-bar' }, fill);
  };
  return el('section', { class: 'card metrics', 'aria-label': t('system.title') },
    metric(s ? t('overview.metric.cpu', { count: s.cores }) : t('system.cpu'), s ? pct(s.cpu) : '—',
      avg == null ? t('overview.metric.collecting') : t('overview.metric.cpuSub', { avg: pct(Math.round(avg)), peak: pct(peak.cpu), time: fmtTime(peak.t) }),
      spark(cpuSeries, { max: 100, label: t('overview.metric.chart', { name: t('system.cpu') }) })),
    metric(t('system.memory'), s ? pct(Math.round((mem / s.memory.total) * 100)) : '—', s ? `${fmtBytes(mem)} / ${fmtBytes(s.memory.total)}` : '',
      spark(h.map((x) => x.mem), { max: s?.memory.total, label: t('overview.metric.chart', { name: t('system.memory') }) })),
    metric(t('system.disk'), s?.disk ? pct(Math.round((disk / s.disk.total) * 100)) : '—', s?.disk ? `${fmtBytes(disk)} / ${fmtBytes(s.disk.total)}` : '', bar(disk, s?.disk?.total)),
    metric(t('overview.metric.dev'), dev.length ? pct(dev.at(-1).cpu) : '—', t('overview.metric.devSub', { mem: fmtBytes(dev.at(-1)?.mem ?? 0), count: projectsWithUse }),
      spark(dev.map((x) => x.cpu), { max: 10, label: t('overview.metric.chart', { name: t('overview.metric.dev') }) })));
}

// Every project with where it runs and what it uses, busiest first.
function projectTable() {
  const projects = state.projects;
  if (!projects?.length) return null;
  const ports = state.ports || [];
  const rows = projects.map((p) => {
    const st = projectState(p);
    const run = p.runs.find((r) => r.status === 'running');
    const owned = ports.filter((x) => (x.run?.projectId ?? x.project?.id) === p.id && ['localhub', 'external', 'orphan', 'docker'].includes(x.source));
    const source = run ? 'localhub' : owned[0]?.source ?? null;
    const up = run ? Math.round((Date.now() - run.startedAt) / 1000) : owned[0]?.uptime ?? null;
    return { p, st, run, source, port: st === 'running' || owned.length ? mainPort(p)?.port ?? owned[0]?.port ?? null : null, up, u: p.usage || { cpu: 0, mem: 0, history: [] } };
  }).sort((a, b) => Number(b.st === 'running') - Number(a.st === 'running') || b.u.cpu - a.u.cpu || b.u.mem - a.u.mem || a.p.name.localeCompare(b.p.name));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  state.overviewPage = Math.min(state.overviewPage ?? 0, pages - 1);
  const shown = rows.slice(state.overviewPage * PAGE_SIZE, (state.overviewPage + 1) * PAGE_SIZE);
  const go = (d) => { state.overviewPage += d; renderOverview(); };
  const head = (k, cls) => el('th', { scope: 'col', class: cls, text: t(k) });
  return el('section', { class: 'card', 'aria-labelledby': 'ov-projects' },
    el('div', { class: 'card-head' },
      el('h3', { class: 'section-title', id: 'ov-projects', text: t('overview.projects') }),
      el('span', { class: 'small muted', text: t('overview.projectsSub', { count: rows.length }) }),
      el('span', { class: 'grow' }),
      pages > 1 && el('div', { class: 'pager row nowrap' },
        iconButton('chevronLeft', t('overview.prev'), () => go(-1)),
        el('span', { class: 'mono small', text: `${state.overviewPage + 1} / ${pages}` }),
        iconButton('chevronRight', t('overview.next'), () => go(1)))),
    el('div', { class: 'table-wrap' }, el('table', { class: 'table health-table' },
      el('thead', {}, el('tr', {}, head('ports.col.project'), head('ports.col.source'), head('ports.col.port', 'num'), head('ports.col.uptime', 'num'),
        head('overview.col.cpu', 'num'), head('ports.col.memory', 'num'), head('overview.col.trend'), head('overview.col.state'), el('th', { scope: 'col', class: 'sr-only', text: t('overview.col.actions') }))),
      el('tbody', {}, shown.map(({ p, st, run, source, port, up, u }) => el('tr', { 'data-state': st },
        el('td', {}, el('button', { type: 'button', class: 'link-btn', on: { click: () => openProject(p.id) } }, p.name), p.framework && el('span', { class: 'small muted', text: ` ${p.framework}` })),
        el('td', { class: 'caps', text: source ? t(`source.${source}`) : '—' }),
        el('td', { class: 'num mono', text: port ? String(port) : '—' }),
        el('td', { class: 'num mono', text: up != null ? fmtDuration(up) : '—' }),
        el('td', { class: 'num mono', text: st === 'running' || u.running ? pct(u.cpu) : '—' }),
        el('td', { class: 'num mono', text: u.running ? fmtBytes(u.mem) : '—' }),
        el('td', { class: 'trend' }, spark(u.history.map((x) => x.cpu), { width: 96, height: 22, max: 5 })),
        el('td', {}, el('span', { class: 'state' }, dot({ running: 'green', failed: 'red', stopped: null }[st]), t(`status.${st === 'failed' ? 'exited' : st}`))),
        el('td', { class: 'num' }, el('div', { class: 'row nowrap end' },
          run ? iconButton('stop', t('action.stopScript', { script: run.script, project: p.name }), () => stopScript(p, run.script), { tone: 'danger' })
            : Object.keys(p.scripts || {}).length > 0 && iconButton('play', t('action.runScript', { script: p.defaultScript || Object.keys(p.scripts)[0], project: p.name }), () => runScript(p, p.defaultScript || Object.keys(p.scripts)[0])),
          iconButton('chevronRight', t('overview.openProject', { project: p.name }), () => openProject(p.id))))))))));
}

function activityCard() {
  const feed = state.activity.slice(-12).reverse();
  return el('section', { class: 'card', 'aria-labelledby': 'ov-activity' },
    el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-activity', text: t('overview.activity') })),
    feed.length
      ? el('ul', { class: 'list feed' }, feed.map((e) => el('li', {},
        dot(activityTone(e)),
        el('span', { class: 'grow', text: activityText(e) }),
        el('time', { datetime: new Date(e.t).toISOString(), title: new Date(e.t).toLocaleString(i18n.lang), text: fmtRelative(e.t) }))))
      : el('p', { class: 'list-empty', text: t('overview.noActivity') }));
}

// How LocalHub is set up, each line linking to where it is changed.
function configCard() {
  const a = state.system?.addresses;
  const h = state.hubSettings;
  const sh = state.shares;
  const u = state.updates;
  const row = (label, value, tone, page) => el('li', {},
    el('span', { class: 'grow', text: label }),
    el('button', { type: 'button', class: 'link-btn small', 'data-tone': tone, on: { click: () => selectPage(page) } }, value));
  const onOff = (v) => t(v ? 'overview.config.on' : 'overview.config.off');
  return el('section', { class: 'card', 'aria-labelledby': 'ov-config' },
    el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-config', text: t('overview.config.title') })),
    el('ul', { class: 'list config-list' },
      row(t('overview.config.addresses'), !a ? '—' : a.http ? t('overview.config.port80') : t('overview.config.panelPort', { port: String(a.panelPort) }), null, 'settings'),
      row('HTTPS', !a ? '—' : a.tls ? t('overview.config.trusted') : t('overview.config.notSet'), a?.tls ? 'green' : null, 'settings'),
      row(t('settings.autoUpdate'), h ? onOff(h.autoUpdate) : '—', h && !h.autoUpdate ? 'amber' : null, 'settings'),
      row(t('nav.updates'), !u ? '—' : u.checks === false ? t('overview.config.off') : u.installed ? t('overview.config.restart', { version: u.installed }) : u.available ? t('overview.config.available', { version: u.latest }) : t('overview.config.upToDate'), u?.available || u?.installed ? 'blue' : null, 'updates'),
      row(t('nav.shares'), !sh ? '—' : sh.cloudflared ? t('overview.config.ready') : t('overview.config.download'), null, 'shares'),
      row(t('settings.startAtLogin'), h ? onOff(h.startAtLogin) : '—', null, 'settings'),
      row(t('settings.editor'), h ? t(`settings.editor.${h.editor}`) : '—', null, 'settings')));
}

// Scripts that exited with an error: what broke and three ways forward.
function failuresCard() {
  const list = state.failures.slice(0, 5);
  if (!list.length) return null;
  return el('section', { class: 'card failures', 'aria-labelledby': 'ov-failed' },
    el('div', { class: 'card-head' },
      el('h3', { class: 'section-title', id: 'ov-failed', text: t('failures.title') }), badge(fmtNum(state.failures.length), 'red'),
      el('span', { class: 'grow' }),
      button(t('failures.clear'), async () => {
        await api('POST', '/api/failures/clear').catch(() => {});
        state.failures = [];
        renderOverview();
      }, { variant: 'tertiary' })),
    el('ul', { class: 'list' }, list.map((f) => {
      const project = projectById(f.projectId);
      return el('li', { class: 'failure' },
        dot('red'),
        el('div', { class: 'list-main' },
          el('div', { class: 'list-title' }, el('span', { text: f.project }), el('code', { class: 'muted small', text: f.script }),
            el('span', { class: 'small muted', text: `${t('failures.exit', { code: String(f.exitCode ?? '?') })} · ${fmtRelative(f.at)}` })),
          f.summary && el('div', { class: 'failure-summary mono small', text: f.summary, title: f.summary })),
        el('div', { class: 'row nowrap' },
          button(t('failures.copy'), async () => { await copyText(f.prompt); toast(t('failures.copied')); }, { iconName: 'copy', size: 'small' }),
          iconButton('terminal', t('action.outputOf', { script: f.script, project: f.project }), () => openLog(f.projectId, f.script)),
          project && iconButton('play', t('action.runScript', { script: f.script, project: f.project }), () => runScript(project, f.script))));
    })));
}

function activityTone(e) {
  if (e.type === 'run') return e.status === 'running' ? 'green' : e.stopped || e.exitCode === 0 ? null : 'red';
  if (e.type === 'kill' || e.type === 'container-stop' || e.type === 'restart') return 'amber';
  if (e.type.endsWith('-failed') || e.type === 'restart-gave-up') return 'red';
  return 'blue';
}

function activityText(e) {
  const project = e.project || t('common.unknownProject');
  if (e.type === 'run') {
    if (e.status === 'running') return t('activity.started', { script: e.script, project });
    if (e.stopped) return t('activity.stopped', { script: e.script, project });
    if (e.exitCode === 0) return t('activity.exited', { script: e.script, project });
    return t('activity.crashed', { script: e.script, project, code: String(e.exitCode ?? '?') });
  }
  if (e.type === 'kill') return t('activity.killed', { name: e.name || t('common.unknownProcess'), pid: String(e.pid), port: String(e.port) });
  if (e.type === 'container-stop') return t('activity.containerStopped', { name: e.name, port: String(e.port) });
  if (e.type === 'project-add') return t('activity.projectAdded', { project });
  if (e.type === 'project-remove') return t('activity.projectRemoved', { project });
  if (e.type === 'share-start') return t('activity.shareStart', { project, url: e.url });
  if (e.type === 'restart') return t('activity.restart', { script: e.script, project, seconds: String(e.seconds), attempt: String(e.attempt) });
  if (e.type === 'restart-gave-up') return t('activity.restartGaveUp', { script: e.script, project });
  if (e.type === 'restart-failed') return t('activity.restartFailed', { script: e.script, project, error: e.error });
  if (e.type === 'autostart-failed') return t('activity.autostartFailed', { script: e.script, project, error: e.error });
  return e.type;
}
