/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, confirmStop, el, emptyState, icon, iconButton, keepFocus, matches, openDialog, pageHead, pageShell, prefs, projectPorts, query, runningRuns, segmented, setPref, state, toast, urlFor } from './core.js';
import { check, openOnPhone } from './ports.js';
import { openShareDialog } from './shares.js';
import { closeLog, openLog } from './dock.js';
import { clearSearch, loadProjects, refreshAll, render } from '../app.js';

// ---------- projects ----------

export function renderProjects() {
  const page = $('page-projects');
  const body = pageShell(page, 'projects-body', () => [
    pageHead(t('projects.title'), t('projects.lede')),
    el('form', { class: 'card card-body form-row', id: 'add-form', autocomplete: 'off', on: { submit: addProjectSubmit } },
      el('div', { class: 'field' },
        el('label', { for: 'add-path', text: t('projects.folder') }),
        el('input', { id: 'add-path', placeholder: t('projects.folderPlaceholder'), required: true, spellcheck: 'false' })),
      el('button', { class: 'btn', 'data-variant': 'primary', type: 'submit', name: 'mode', value: 'add' }, icon('plus'), t('projects.add')),
      el('button', { class: 'btn', type: 'submit', name: 'mode', value: 'scan' }, icon('search'), t('projects.find'))),
    el('div', { id: 'scan-results', class: 'card card-body', hidden: true }),
  ]);
  if (state.suggestions === undefined) loadSuggestions();
  keepFocus(body, () => body.replaceChildren(projectsBody()));
  // Opened from the project list on the left: bring that card into view and mark it for a moment.
  if (state.scrollToProject) {
    const card = body.querySelector(`[data-project="${CSS.escape(state.scrollToProject)}"]`);
    // The suggestions card loads later and pushes the cards down: scroll again once it is there.
    if (state.suggestions !== null) state.scrollToProject = null;
    card?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    card?.classList.add('flash');
    setTimeout(() => card?.classList.remove('flash'), 1600);
  }
}

export async function openInEditor(p) {
  try {
    const r = await api('POST', '/api/projects/editor', { id: p.id });
    toast(t('projects.editorOpened', { project: p.name, editor: t(`settings.editor.${r.editor}`) }));
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- suggestions ----------

// Projects LocalHub found by itself: dev servers already running and projects in the usual code
// folders. Loaded when the page opens and after projects change, not on every refresh.
export async function loadSuggestions() {
  state.suggestions ??= null;
  try {
    ({ suggestions: state.suggestions } = await api('GET', '/api/discover'));
  } catch {
    state.suggestions = [];
  }
  if (state.page === 'projects') renderProjects();
}

function suggestionsCard() {
  const list = state.suggestions;
  if (!list?.length) return null;
  const off = state.suggestOff ??= new Set(); // unticked paths, kept across refreshes
  const picked = () => list.map((f) => f.path).filter((p) => !off.has(p));
  return el('section', { class: 'card card-body suggest', 'aria-labelledby': 'suggest-title' },
    el('h3', { id: 'suggest-title', text: t('projects.suggestedTitle', { count: list.length }) }),
    el('p', { class: 'muted small', text: t('projects.suggestedText') }),
    el('ul', { class: 'scan-list' }, list.map((f) => el('li', {}, el('label', { class: 'check' },
      el('input', { type: 'checkbox', value: f.path, checked: !off.has(f.path), on: { change: (e) => (e.target.checked ? off.delete(f.path) : off.add(f.path)) } }),
      el('span', {}, el('strong', { text: f.name }), ' ',
        f.port ? badge(t('projects.suggestedRunning', { port: String(f.port) }), 'green') : null, ' ',
        el('span', { class: 'mono small muted', text: f.path })))))),
    el('div', { class: 'row gap-top' },
      button(t('projects.addSelected'), async () => {
        const paths = picked();
        if (!paths.length) return;
        try {
          await api('POST', '/api/projects', { paths });
          toast(t('toast.addedMany', { count: paths.length }));
        } catch (err) {
          toast(err.message, 'error');
        }
        await loadProjects();
        loadSuggestions();
      }, { variant: 'primary' }),
      button(t('projects.notNow'), async () => {
        await api('POST', '/api/discover/hide', { paths: list.map((f) => f.path) }).catch((err) => toast(err.message, 'error'));
        state.suggestions = [];
        renderProjects();
      }, { variant: 'tertiary' })));
}

function projectsBody() {
  if (state.projectsError && !state.projects) {
    return emptyState({ iconName: 'alert', tone: 'error', title: t('projects.loadError'), text: state.projectsError, action: button(t('action.retry'), refreshAll) });
  }
  if (!state.projects) return el('div', { class: 'card card-body gap-top', 'aria-busy': 'true' }, el('div', { class: 'skeleton' }), el('span', { class: 'sr-only', text: t('status.loading') }));
  const all = state.projects;
  const suggest = suggestionsCard();
  if (all.length === 0) {
    if (suggest) return el('div', { class: 'gap-top' }, suggest);
    return el('div', { class: 'gap-top' }, emptyState({
      iconName: 'folder', title: t('projects.emptyTitle'), text: t('projects.emptyText'),
      action: button(t('projects.add'), () => $('add-path').focus(), { variant: 'primary', size: null }),
    }));
  }
  const isRunning = (p) => p.runs.some((r) => r.status === 'running');
  const counts = { all: all.length, running: all.filter(isRunning).length, favorites: all.filter((p) => p.favorite).length };
  const q = query();
  const list = all
    .filter((p) => state.projectFilter === 'all' || (state.projectFilter === 'running' ? isRunning(p) : p.favorite))
    .filter((p) => matches(q, p.name, p.path, Object.keys(p.scripts).join(' ')))
    .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (isRunning(b) ? 1 : 0) - (isRunning(a) ? 1 : 0) || a.name.localeCompare(b.name, i18n.lang));

  const toolbar = el('div', { class: 'toolbar' },
    segmented(t('projects.filter'), ['all', 'running', 'favorites'].map((v) => ({ value: v, text: t(`projects.filter.${v}`), count: counts[v] })),
      state.projectFilter, (v) => { state.projectFilter = v; renderProjects(); }),
    segmented(t('projects.view'), [
      { value: 'grid', iconName: 'grid', text: t('projects.viewGrid') },
      { value: 'list', iconName: 'list', text: t('projects.viewList') },
    ], prefs.projectView, (v) => { setPref('projectView', v); renderProjects(); }));

  let body;
  if (list.length === 0) {
    body = q
      ? emptyState({ iconName: 'search', title: t('search.noMatchTitle'), text: t('search.noMatchText', { query: $('search').value.trim() }), action: button(t('search.clear'), clearSearch) })
      : emptyState({ iconName: 'folder', title: t(`projects.empty.${state.projectFilter}`) });
  } else body = prefs.projectView === 'list' ? projectTable(list) : el('ul', { class: 'projects' }, list.map(projectCard));
  return el('div', {}, suggest, toolbar, body);
}

function projectStatus(p) {
  const running = p.runs.filter((r) => r.status === 'running').length;
  if (running) return badge(t('status.runningCount', { count: running }), 'green');
  if (p.exists === false) return badge(t('status.missing'), 'red');
  return badge(t('status.stopped'));
}

function projectCard(p) {
  const runs = new Map(p.runs.map((r) => [r.script, r]));
  const running = p.runs.some((r) => r.status === 'running');
  const ports = projectPorts(p.id);
  const installRun = runs.get('install');

  // Hidden scripts are left out; the default script comes first.
  const scripts = Object.entries(p.scripts)
    .filter(([name]) => !p.hiddenScripts?.includes(name))
    .sort((x, y) => (y[0] === p.defaultScript) - (x[0] === p.defaultScript))
    .map(([name, cmd]) => {
    const r = runs.get(name);
    const on = r?.status === 'running';
    const exit = r && !on ? (r.stopped ? [t('status.stopped')] : r.exitCode === 0 ? [t('status.exited')] : [t('status.exitedCode', { code: String(r.exitCode ?? '?') }), 'red']) : null;
    return el('li', { class: 'script' },
      el('code', { text: name, title: name }),
      el('span', { class: 'script-cmd', text: cmd, title: cmd }),
      el('span', {}, name === p.defaultScript && badge(t('ps.defaultBadge'), 'blue'), name === p.defaultScript && ' ', on ? badge(t('status.running'), 'green') : exit && badge(exit[0], exit[1])),
      el('span', { class: 'script-actions' },
        r && iconButton('terminal', t('action.outputOf', { script: name, project: p.name }), () => openLog(p.id, name)),
        on && iconButton('restart', t('action.restartScript', { script: name, project: p.name }), () => restartScript(p, name)),
        on ? button(t('action.stop'), () => stopScript(p, name), { iconName: 'stop', label: t('action.stopScript', { script: name, project: p.name }) })
          : button(t('action.run'), () => runScript(p, name), { iconName: 'play', label: t('action.runScript', { script: name, project: p.name }) })));
  });

  return el('li', { class: 'card project', 'data-running': String(running), 'data-project': p.id },
    el('div', { class: 'project-head' },
      iconButton(p.favorite ? 'starFill' : 'star', t(p.favorite ? 'projects.unfavorite' : 'projects.favorite', { project: p.name }), () => toggleFavorite(p), { pressed: !!p.favorite }),
      el('div', { class: 'grow' },
        el('div', { class: 'project-title' }, el('h3', { text: p.name }), projectStatus(p),
          ports.map((port) => el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}`, 'aria-label': t('action.openPortOf', { project: p.name, port: String(port) }) }))),
        el('div', { class: 'project-meta' },
          p.framework && badge(p.framework, 'blue'),
          (p.kinds || []).filter((k) => KINDS[k]).map((k) => badge(KINDS[k])),
          p.kinds?.includes('node') && p.pm && badge(p.pm, null, 'mono'),
          p.branch && el('span', { class: 'branch mono', title: t('projects.branch'), text: p.branch }),
          !running && p.lastPort && el('span', { class: 'mono', title: t('projects.lastPort'), text: `:${p.lastPort}` }),
          el('span', { class: 'project-path', title: p.path, text: p.path })),
        p.url && el('div', { class: 'project-host' },
          el('a', { class: 'host-link mono', href: p.url, target: '_blank', rel: 'noreferrer', text: p.url.replace(/^https?:\/\/|\/$/g, '') }),
          iconButton('tag', t('projects.renameHost', { project: p.name }), () => renameHost(p)),
          mainPort(p) && iconButton('phone', t('ports.phoneOf', { name: p.name }), () => openOnPhone(mainPort(p))),
          running && iconButton('share', t('shares.shareOf', { name: p.name }), () => openShareDialog({ projectId: p.id })))),
      el('div', { class: 'row nowrap' },
        p.startList?.length > 1 && (running
          ? button(t('projects.stopAll'), () => stopTogether(p), { iconName: 'stop' })
          : button(t('projects.startTogether'), () => startTogether(p), { iconName: 'play', title: p.startList.join(' → ') })),
        installRun && iconButton('terminal', t('projects.installOutput'), () => openLog(p.id, 'install')),
        iconButton('gear', t('ps.title', { project: p.name }), () => openProjectSettings(p)),
        iconButton('code', t('projects.openEditor', { project: p.name }), () => openInEditor(p)),
        iconButton('folderOpen', t('projects.openFolder'), () => openFolder(p)),
        iconButton('trash', t('projects.remove', { project: p.name }), () => removeProject(p), { tone: 'danger' }))),
    p.composeError && el('div', { class: 'note' }, el('span', { text: t('projects.composeError', { reason: p.composeError }) })),
    p.needsInstall && el('div', { class: 'note' },
      el('span', { text: t('projects.installNeeded', { reason: p.needsInstall }) }),
      installRun?.status === 'running' ? badge(t('status.installing'), 'amber')
        : p.install && button(t('projects.runCommand', { command: p.install.display }), () => runScript(p, 'install'))),
    Object.keys(p.scripts).length
      ? el('ul', { class: 'scripts' }, scripts)
      : el('p', { class: 'muted small card-body', text: t('projects.noTasks') }));
}

// Ecosystems shown as a badge; Node projects show their package manager instead.
const KINDS = { python: 'Python', go: 'Go', rust: 'Rust', compose: 'Compose' };

function projectTable(list) {
  return el('div', { class: 'table-wrap' }, el('table', {},
    el('caption', { class: 'sr-only', text: t('projects.title') }),
    el('thead', {}, el('tr', {},
      el('th', { class: 'check' }, el('span', { class: 'sr-only', text: t('projects.favoriteCol') })),
      ['projects.col.name', 'projects.col.status', 'projects.col.ports', 'projects.col.pm', 'projects.col.path'].map((k) => el('th', { scope: 'col', text: t(k) })),
      el('th', {}, el('span', { class: 'sr-only', text: t('common.actions') })))),
    el('tbody', {}, list.map((p) => {
      const main = (p.defaultScript && p.scripts[p.defaultScript] ? p.defaultScript : null) ?? p.main ?? Object.keys(p.scripts)[0];
      const r = main && p.runs.find((x) => x.script === main);
      const on = r?.status === 'running';
      return el('tr', {},
        el('td', { class: 'check' }, iconButton(p.favorite ? 'starFill' : 'star', t(p.favorite ? 'projects.unfavorite' : 'projects.favorite', { project: p.name }), () => toggleFavorite(p), { pressed: !!p.favorite })),
        el('td', {}, el('strong', { text: p.name })),
        el('td', {}, projectStatus(p)),
        el('td', {}, el('span', { class: 'row nowrap' }, projectPorts(p.id).map((port) => el('a', { class: 'port-link', href: urlFor(port), target: '_blank', rel: 'noreferrer', text: `:${port}` })))),
        el('td', { class: 'mono small', text: (p.kinds?.includes('node') && p.pm) || KINDS[p.kind] || '—' }),
        el('td', { class: 'project-path muted', title: p.path, text: p.path }),
        el('td', { class: 'actions' }, el('div', { class: 'row' },
          r && iconButton('terminal', t('action.outputOf', { script: main, project: p.name }), () => openLog(p.id, main)),
          main && (on ? button(t('action.stopNamed', { script: main }), () => stopScript(p, main), { iconName: 'stop' })
            : button(t('action.runNamed', { script: main }), () => runScript(p, main), { iconName: 'play' })),
          iconButton('folderOpen', t('projects.openFolder'), () => openFolder(p)))));
    }))));
}

export async function runScript(p, script, force = false) {
  try {
    await api('POST', '/api/run', { id: p.id, script, force });
    toast(t('toast.started', { script, project: p.name }));
    openLog(p.id, script);
  } catch (err) {
    if (err.status === 409 && err.data.conflict) {
      const c = err.data.conflict;
      const ok = await openDialog({
        title: t('dialog.portBusyTitle', { port: String(c.port) }),
        text: t('dialog.portBusyText', { owner: c.name || t('common.unknownProcess'), pid: String(c.pid), port: String(c.port), project: p.name, script }),
        ok: t('dialog.portBusyOk'), variant: 'error',
      });
      if (ok) return runScript(p, script, true);
    } else toast(t('toast.startFailed', { script, error: err.message }), 'error');
  }
  refreshAll();
}

// Starts the project's "Start together" list in order; says which step failed, if one did.
async function startTogether(p) {
  toast(t('projects.starting', { project: p.name, steps: p.startList.join(' → ') }));
  try {
    const { failed } = await api('POST', '/api/projects/start-together', { id: p.id });
    if (failed) toast(t('projects.stepFailed', { script: failed.script, reason: failed.reason }), 'error');
    else toast(t('projects.allStarted', { project: p.name }));
  } catch (err) {
    toast(err.message, 'error');
  }
  refreshAll();
}

async function stopTogether(p) {
  try {
    await api('POST', '/api/projects/stop-all', { id: p.id });
    toast(t('projects.allStopped', { project: p.name }));
  } catch (err) {
    toast(err.message, 'error');
  }
  refreshAll();
}

export async function stopScript(p, script, { quiet = false } = {}) {
  try {
    await api('POST', '/api/stop', { id: p.id, script });
    if (!quiet) toast(t('toast.stopped', { script, project: p.name }));
    return true;
  } catch (err) {
    toast(t('toast.stopFailed', { script, error: err.message }), 'error');
    return false;
  } finally {
    if (!quiet) refreshAll();
  }
}

export async function restartScript(p, script) {
  if (await stopScript(p, script, { quiet: true })) await runScript(p, script);
}

export async function stopAllScripts() {
  const runs = runningRuns();
  if (!runs.length) return;
  const ok = await confirmStop({ title: t('dialog.stopAllTitle', { count: runs.length }), text: t('dialog.stopAllText'), ok: t('dialog.stopAllOk') });
  if (!ok) return;
  const results = await Promise.all(runs.map(({ project, run }) => stopScript(project, run.script, { quiet: true })));
  toast(t('toast.stoppedMany', { count: results.filter(Boolean).length }));
  refreshAll();
}

async function toggleFavorite(p) {
  try {
    await api('POST', '/api/projects/favorite', { id: p.id, favorite: !p.favorite });
    p.favorite = !p.favorite;
    render();
  } catch (err) {
    toast(err.message, 'error');
  }
}

// The port object of a project's running dev server (the one it used last, else the lowest).
export function mainPort(project) {
  const own = (state.ports || []).filter((x) => (x.run?.projectId ?? x.project?.id) === project.id && ['localhub', 'external', 'orphan'].includes(x.source));
  return own.find((x) => x.port === project.lastPort) ?? own.sort((a, b) => a.port - b.port)[0] ?? null;
}

// ---------- project settings ----------

const field = (label, control, hint) => el('label', { class: 'form-field' }, el('span', { class: 'form-label', text: label }), control, hint && el('span', { class: 'form-hint', text: hint }));
const checkbox = (label, checked, hint) => {
  const input = el('input', { type: 'checkbox', checked });
  return { input, node: el('label', { class: 'form-check' }, input, el('span', {}, el('span', { text: label }), hint && el('span', { class: 'form-hint', text: hint }))) };
};
const select = (value, options) => el('select', {}, options.map(([v, text]) => el('option', { value: v, selected: v === (value ?? ''), text })));

// Every setting of a project in one dialog; saved together.
export async function openProjectSettings(p) {
  const names = Object.keys(p.scripts);
  const together = el('input', { value: (p.startTogether || []).join(', '), placeholder: (p.startList || []).join(', '), spellcheck: 'false' });
  const commands = el('textarea', { rows: 3, spellcheck: 'false', placeholder: 'dev: air -c .air.toml',
    value: Object.entries(p.commands || {}).map(([k, v]) => `${k}: ${v}`).join('\n') });
  const defaultScript = select(p.defaultScript, [['', t('ps.auto')], ...names.map((n) => [n, n])]);
  const pm = select(p.pmOverride, [['', t('ps.pmDetected', { pm: p.pmDetected || 'npm' })], ...['npm', 'pnpm', 'yarn', 'bun'].map((x) => [x, x])]);
  const rows = names.map((n) => ({
    name: n,
    args: el('input', { value: p.args?.[n] || '', placeholder: '--host', spellcheck: 'false', 'aria-label': t('ps.argsOf', { script: n }) }),
    shown: el('input', { type: 'checkbox', checked: !p.hiddenScripts?.includes(n), 'aria-label': t('ps.showOf', { script: n }) }),
  }));
  const port = el('input', { type: 'number', min: 1, max: 65535, value: p.port ?? '', placeholder: p.lastPort ? String(p.lastPort) : '' });
  const expose = checkbox(t('ps.expose'), !!p.expose, t('ps.exposeHint'));
  const nodeEnv = select(p.nodeEnv, [['', t('ps.unset')], ['development', 'development'], ['production', 'production'], ['test', 'test']]);
  const listId = `env-files-${p.id}`;
  const envFile = el('input', { value: p.envFile || '', placeholder: p.envFiles?.[0] || '.env.local', list: listId, spellcheck: 'false' });
  const autoStart = checkbox(t('ps.autoStart'), !!p.autoStart);
  const restart = checkbox(t('ps.restartOnCrash'), !!p.restartOnCrash, t('ps.restartHint'));
  const openReady = checkbox(t('ps.openOnReady'), !!p.openOnReady);
  const notify = checkbox(t('ps.notify'), p.notify !== false);
  const displayName = el('input', { value: p.displayName || '', placeholder: p.packageName || p.name, maxlength: 80 });

  const content = el('div', { class: 'settings-form' },
    el('h4', { text: t('ps.run') }),
    field(t('ps.defaultScript'), defaultScript, t('ps.defaultHint')),
    p.kinds?.includes('node') && field(t('ps.pm'), pm),
    field(t('ps.commands'), commands, t('ps.commandsHint')),
    field(t('ps.together'), together, t('ps.togetherHint')),
    names.length > 0 && el('div', { class: 'form-field' }, el('span', { class: 'form-label', text: t('ps.scripts') }),
      el('table', { class: 'script-settings' },
        el('thead', {}, el('tr', {}, el('th', { text: t('ps.script') }), el('th', { text: t('ps.args') }), el('th', { text: t('ps.show') }))),
        el('tbody', {}, rows.map((r) => el('tr', {}, el('td', {}, el('code', { text: r.name })), el('td', {}, r.args), el('td', {}, r.shown))))),
      el('span', { class: 'form-hint', text: t('ps.argsHint') })),
    el('h4', { text: t('ps.env') }),
    field(t('ps.port'), port, t('ps.portHint')),
    expose.node,
    field('NODE_ENV', nodeEnv),
    field(t('ps.envFile'), envFile, t('ps.envFileHint')),
    el('datalist', { id: listId }, (p.envFiles || []).map((f) => el('option', { value: f }))),
    el('h4', { text: t('ps.behavior') }),
    autoStart.node, restart.node, openReady.node, notify.node,
    el('h4', { text: t('ps.display') }),
    field(t('ps.displayName'), displayName));

  if (!(await openDialog({ title: t('ps.title', { project: p.name }), content, ok: t('action.save') }))) return;
  // "name: command" lines; a command that is gone is sent empty, which removes it.
  const lines = Object.fromEntries(commands.value.split('\n').map((l) => /^\s*([^:\s]+)\s*:\s*(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  const settings = {
    startTogether: together.value.split(/[\s,]+/).filter(Boolean),
    commands: { ...Object.fromEntries(Object.keys(p.commands || {}).map((k) => [k, ''])), ...lines },
    id: p.id,
    defaultScript: defaultScript.value || null,
    pm: pm.value || null,
    args: Object.fromEntries(rows.map((r) => [r.name, r.args.value.trim()])),
    hiddenScripts: rows.filter((r) => !r.shown.checked).map((r) => r.name),
    port: port.value ? Number(port.value) : null,
    expose: expose.input.checked,
    nodeEnv: nodeEnv.value || null,
    envFile: envFile.value.trim() || null,
    autoStart: autoStart.input.checked,
    restartOnCrash: restart.input.checked,
    openOnReady: openReady.input.checked,
    notify: notify.input.checked,
    displayName: displayName.value.trim() || null,
  };
  try {
    await api('POST', '/api/projects/settings', settings);
    toast(t('ps.saved', { project: settings.displayName || p.packageName || p.name }));
  } catch (err) {
    toast(err.message, 'error');
  }
  loadProjects();
}

async function renameHost(p) {
  const value = await openDialog({ title: t('projects.renameHost', { project: p.name }), ok: t('dialog.labelOk'), input: { label: t('projects.hostLabel'), value: p.host || '' } });
  if (value === null) return;
  try {
    await api('POST', '/api/projects/host', { id: p.id, host: value.trim().toLowerCase() });
  } catch (err) {
    toast(err.message, 'error');
  }
  loadProjects();
}

export async function openFolder(p) {
  try {
    await api('POST', '/api/open', { id: p.id });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function removeProject(p) {
  const ok = await openDialog({ title: t('dialog.removeTitle', { project: p.name }), text: t('dialog.removeText'), ok: t('dialog.removeOk'), variant: 'error' });
  if (!ok) return;
  try {
    await api('POST', '/api/projects/remove', { id: p.id });
    toast(t('toast.removed', { project: p.name }));
    for (const tab of state.dock.tabs.filter((x) => x.id === p.id)) closeLog(tab.key);
  } catch (err) {
    toast(err.message, 'error');
  }
  loadProjects();
}

async function addProjectSubmit(e) {
  e.preventDefault();
  const value = $('add-path').value;
  const btn = e.submitter;
  btn?.setAttribute('aria-busy', 'true');
  try {
    if (btn?.value === 'scan') {
      const { found, root } = await api('POST', '/api/projects/scan', { root: value });
      renderScan(found, root);
    } else {
      const { projects } = await api('POST', '/api/projects', { path: value });
      $('add-path').value = '';
      toast(t('toast.added', { project: projects[0].name }));
      loadProjects();
      loadSuggestions();
    }
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    btn?.removeAttribute('aria-busy');
  }
}

function renderScan(found, root) {
  const box = $('scan-results');
  box.hidden = false;
  const close = () => { box.hidden = true; box.replaceChildren(); };
  if (found.length === 0) {
    return box.replaceChildren(el('div', { class: 'row spread' }, el('span', { class: 'muted', text: t('projects.scanNone', { root }) }), button(t('action.close'), close, { variant: 'tertiary' })));
  }
  const items = found.map((f) => el('li', {}, el('label', { class: 'check' },
    el('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
    el('span', {}, el('strong', { text: f.name }), ' ', el('span', { class: 'mono small muted', text: f.added ? t('projects.scanAdded', { path: f.path }) : f.path })))));
  box.replaceChildren(
    el('h3', { text: t('projects.scanFound', { count: found.length }) }),
    el('ul', { class: 'scan-list' }, items),
    el('div', { class: 'row gap-top' },
      button(t('projects.addSelected'), async () => {
        const paths = [...box.querySelectorAll('input:checked:not(:disabled)')].map((i) => i.value);
        if (paths.length) {
          try {
            await api('POST', '/api/projects', { paths });
            toast(t('toast.addedMany', { count: paths.length }));
          } catch (err) {
            toast(err.message, 'error');
          }
        }
        close();
        loadProjects();
        loadSuggestions();
      }, { variant: 'primary' }),
      button(t('action.cancel'), close, { variant: 'tertiary' })));
}
