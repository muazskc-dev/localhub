/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, copyText, dot, el, iconButton, isSystem, keepFocus, pageHead, projectById, projectPorts, runningRuns, state, toast, urlFor } from './core.js';
import { mainPort, restartScript, runScript, stopAllScripts, stopScript } from './projects.js';
import { openOnPhone } from './ports.js';
import { killMany } from './ports.js';
import { openLog } from './dock.js';
import { selectPage } from '../app.js';

// ---------- overview ----------

export function renderOverview() {
  const page = $('page-overview');
  const runs = runningRuns();
  const ports = (state.ports || []).filter((p) => !isSystem(p));
  const orphans = ports.filter((p) => p.source === 'orphan' && !p.protected);
  const stale = ports.filter((p) => p.stale);
  const fromHub = ports.filter((p) => p.source === 'localhub').length;
  const projectCount = new Set(runs.map((r) => r.project.id)).size;
  const loaded = state.projects && state.ports;
  const num = (n) => (loaded ? fmtNum(n) : '—');

  const stat = (labelKey, value, sub, tone, go) => el('button', { type: 'button', class: 'stat', 'data-tone': tone, on: { click: go } },
    el('span', { class: 'stat-label', text: t(labelKey) }),
    el('span', { class: 'stat-value', text: value }),
    el('span', { class: 'stat-sub', text: sub }));

  const runningList = runs.length
    ? el('ul', { class: 'list' }, runs.map(({ project: p, run: r }) => {
      const pp = projectPorts(p.id);
      return el('li', {},
        dot('green'),
        el('div', { class: 'list-main' },
          el('div', { class: 'list-title' }, el('span', { text: p.name }), el('code', { class: 'muted small', text: r.script })),
          el('div', { class: 'list-sub' }, t('overview.runningFor', { time: fmtDuration(Math.round((Date.now() - r.startedAt) / 1000)) }), pp.length ? ' · ' : '',
            pp.map((port, i) => [i ? ', ' : '', el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}` })]))),
        el('div', { class: 'row nowrap' },
          iconButton('terminal', t('action.outputOf', { script: r.script, project: p.name }), () => openLog(p.id, r.script)),
          mainPort(p) && iconButton('phone', t('ports.phoneOf', { name: p.name }), () => openOnPhone(mainPort(p))),
          iconButton('restart', t('action.restartScript', { script: r.script, project: p.name }), () => restartScript(p, r.script)),
          iconButton('stop', t('action.stopScript', { script: r.script, project: p.name }), () => stopScript(p, r.script), { tone: 'danger' })));
    }))
    : el('p', { class: 'list-empty', text: t('overview.nothingRunning') });

  const feed = state.activity.slice(-30).reverse();
  const activityList = feed.length
    ? el('ul', { class: 'list feed' }, feed.map((e) => el('li', {},
      dot(activityTone(e)),
      el('span', { class: 'grow', text: activityText(e) }),
      el('time', { datetime: new Date(e.t).toISOString(), title: new Date(e.t).toLocaleString(i18n.lang), text: fmtRelative(e.t) }))))
    : el('p', { class: 'list-empty', text: t('overview.noActivity') });

  keepFocus(page, () => page.replaceChildren(
    pageHead(t('overview.title'), t('overview.lede')),
    el('div', { class: 'stats' },
      stat('overview.running', num(runs.length), t('overview.runningSub', { count: projectCount }), runs.length ? 'green' : null, () => { state.projectFilter = 'running'; selectPage('projects'); }),
      stat('overview.ports', num(ports.length), t('overview.portsSub', { count: fromHub }), null, () => { state.portFilter = 'all'; selectPage('ports'); }),
      stat('overview.orphans', num(orphans.length), t('overview.orphansSub'), orphans.length ? 'amber' : null, () => { state.portFilter = 'orphan'; selectPage('ports'); }),
      stat('overview.stale', num(stale.length), t('overview.staleSub'), stale.length ? 'amber' : null, () => { state.portFilter = 'stale'; selectPage('ports'); })),
    el('div', { class: 'actions-bar' },
      button(t('overview.stopAll', { count: runs.length }), stopAllScripts, { iconName: 'stop', disabled: !runs.length }),
      button(t('overview.cleanOrphans', { count: orphans.length }), () => killMany(orphans, 'orphans'), { iconName: 'broom', disabled: !orphans.length }),
      button(t('projects.add'), () => { selectPage('projects'); $('add-path')?.focus(); }, { iconName: 'plus' }),
      button(t('network.scan'), () => selectPage('network'), { iconName: 'wifi' })),
    ...[failuresCard()].filter(Boolean), // replaceChildren would print a null as text
    el('div', { class: 'split' },
      el('section', { class: 'card', 'aria-labelledby': 'ov-running' },
        el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-running', text: t('overview.runningNow') }), badge(num(runs.length))),
        state.projects ? runningList : el('p', { class: 'list-empty', text: t('status.loading') })),
      el('section', { class: 'card', 'aria-labelledby': 'ov-activity' },
        el('div', { class: 'card-head' }, el('h3', { class: 'section-title', id: 'ov-activity', text: t('overview.activity') })),
        activityList))));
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
