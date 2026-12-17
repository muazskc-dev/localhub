/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, confirmStop, copyText, el, emptyState, icon, iconButton, isSystem, keepFocus, matches, openDialog, pageHead, portKey, prefs, query, segmented, setPref, state, toast, urlFor } from './core.js';
import { clearSearch, loadPorts, refreshAll, renderNav } from '../app.js';
import { openShareDialog } from './shares.js';

// ---------- ports ----------

const SOURCE_TONE = { localhub: 'blue', orphan: 'amber' };
const PORT_FILTERS = {
  all: (p) => prefs.showSystem || !isSystem(p),
  localhub: (p) => p.source === 'localhub',
  external: (p) => p.source === 'external',
  orphan: (p) => p.source === 'orphan',
  exposed: (p) => p.exposed && !isSystem(p),
  stale: (p) => p.stale,
  system: (p) => isSystem(p),
};
const SORTS = {
  port: (p) => p.port,
  process: (p) => (p.name || '').toLowerCase(),
  source: (p) => p.source,
  project: (p) => (p.label || p.project?.name || p.container?.name || '￿').toLowerCase(),
  uptime: (p) => p.uptime ?? -1,
  memory: (p) => p.memory ?? -1,
};

function visiblePorts() {
  const q = query();
  const { key, dir } = state.sort;
  return (state.ports || [])
    .filter(PORT_FILTERS[state.portFilter])
    .filter((p) => matches(q, p.port, p.pid, p.name, p.cmd, p.project?.name, p.label, t(`source.${p.source}`)))
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1; // pinned ports stay on top
      const x = SORTS[key](a);
      const y = SORTS[key](b);
      return (x < y ? -1 : x > y ? 1 : a.port - b.port) * dir;
    });
}

export function renderPorts() {
  const page = $('page-ports');
  const all = state.ports;
  const head = pageHead(t('ports.title'), t('ports.lede'),
    el('label', { class: 'check small' }, el('input', { type: 'checkbox', checked: prefs.showSystem, on: { change: (e) => { setPref('showSystem', e.target.checked); renderPorts(); renderNav(); } } }), t('ports.showSystem')));

  if (state.portsError && !all) {
    return page.replaceChildren(head, emptyState({ iconName: 'alert', tone: 'error', title: t('ports.loadError'), text: state.portsError, action: button(t('action.retry'), refreshAll) }));
  }
  const counts = Object.fromEntries(Object.keys(PORT_FILTERS).map((k) => [k, (all || []).filter(PORT_FILTERS[k]).length]));
  const toolbar = el('div', { class: 'toolbar' },
    segmented(t('ports.filter'), Object.keys(PORT_FILTERS).map((k) => ({ value: k, text: t(`ports.filter.${k}`), count: all ? counts[k] : null })),
      state.portFilter, (v) => { state.portFilter = v; state.selected.clear(); renderPorts(); }));

  if (!all) {
    const rows = Array.from({ length: 6 }, () => el('tr', {}, Array.from({ length: 8 }, () => el('td', {}, el('div', { class: 'skeleton' })))));
    return page.replaceChildren(head, toolbar, el('div', { class: 'table-wrap', 'aria-busy': 'true' }, el('table', {}, portsHead([]), el('tbody', {}, rows))), el('span', { class: 'sr-only', text: t('status.loading') }));
  }

  const rows = visiblePorts();
  // Drop selections that are no longer listed (process gone or filtered out).
  const keys = new Set(rows.map(portKey));
  for (const k of state.selected) if (!keys.has(k)) state.selected.delete(k);

  let body;
  if (rows.length === 0) {
    body = query()
      ? emptyState({ iconName: 'search', title: t('search.noMatchTitle'), text: t('search.noMatchText', { query: $('search').value.trim() }), action: button(t('search.clear'), clearSearch) })
      : emptyState({ iconName: 'plug', title: t(`ports.empty.${state.portFilter}`), text: state.portFilter === 'all' ? t('ports.emptyText') : null });
  } else {
    body = el('div', { class: 'table-wrap' }, el('table', {},
      el('caption', { class: 'sr-only', text: t('ports.caption') }), portsHead(rows), el('tbody', {}, rows.map(portRow))));
  }

  const selected = rows.filter((p) => state.selected.has(portKey(p)));
  const bulk = selected.length > 0 && el('div', { class: 'bulk', role: 'region', 'aria-label': t('ports.bulk') },
    el('strong', { class: 'grow', text: t('ports.selected', { count: selected.length }) }),
    button(t('ports.stopSelected'), () => killMany(selected, 'selected'), { variant: 'error', iconName: 'stop' }),
    button(t('ports.clearSelection'), () => { state.selected.clear(); renderPorts(); }, { variant: 'tertiary' }));

  keepFocus(page, () => page.replaceChildren(...[head, toolbar, bulk, body].filter(Boolean)));
  if (state.detail) renderDrawer();
}

function portsHead(rows) {
  const selectable = rows.filter((p) => !p.protected);
  const allChecked = selectable.length > 0 && selectable.every((p) => state.selected.has(portKey(p)));
  const sortable = (key, cls) => {
    const active = state.sort.key === key;
    return el('th', { scope: 'col', class: cls, 'aria-sort': active ? (state.sort.dir === 1 ? 'ascending' : 'descending') : null },
      el('button', { type: 'button', class: 'sort', on: { click: () => { state.sort = { key, dir: active ? -state.sort.dir : 1 }; renderPorts(); } } }, t(`ports.col.${key}`), icon('arrowUp')));
  };
  return el('thead', {}, el('tr', {},
    el('th', { class: 'check' }, el('input', {
      type: 'checkbox', 'aria-label': t('ports.selectAll'), checked: allChecked, disabled: !selectable.length,
      on: { change: (e) => { for (const p of selectable) e.target.checked ? state.selected.add(portKey(p)) : state.selected.delete(portKey(p)); renderPorts(); } },
    })),
    sortable('port'), sortable('process'), sortable('source'), sortable('project'), sortable('uptime', 'num'), sortable('memory', 'num'),
    el('th', { scope: 'col', text: t('ports.col.http') }),
    el('th', {}, el('span', { class: 'sr-only', text: t('common.actions') }))));
}

function portRow(p) {
  const key = portKey(p);
  const health = state.health.get(p.port);
  const project = [p.label, p.project?.name, p.container && `${p.container.name} (${p.container.image})`].filter(Boolean).join(' · ');
  const stop = (e) => { e.stopPropagation(); killPort(p); };
  return el('tr', {
    'data-clickable': '', 'aria-selected': state.detail === key ? 'true' : null,
    on: { click: (e) => { if (!e.target.closest('button, a, input')) openDrawer(key); } },
  },
  el('td', { class: 'check' }, el('input', {
    type: 'checkbox', 'aria-label': t('ports.selectRow', { port: String(p.port) }), checked: state.selected.has(key), disabled: !!p.protected,
    on: { change: (e) => { e.target.checked ? state.selected.add(key) : state.selected.delete(key); renderPorts(); } },
  })),
  el('td', { class: 'port' }, el('button', { type: 'button', class: 'sort', text: String(p.port), 'aria-label': t('ports.details', { port: String(p.port) }), on: { click: () => openDrawer(key) } })),
  el('td', { title: p.cmd || '' }, el('span', { text: p.name || t('common.unknownProcess') }), ' ', el('span', { class: 'pid', text: p.pid ?? '' })),
  el('td', {}, badge(t(`source.${p.source}`), SOURCE_TONE[p.source]), exposedBadge(p), p.userProtected && [' ', badge(t('ports.userProtected'), 'blue')], p.pinned && [' ', badge(t('portSettings.pinnedBadge'))]),
  el('td', { title: p.project?.path || '' }, p.url ? el('a', { href: p.url, target: '_blank', rel: 'noreferrer', text: project }) : project || '—'),
  el('td', { class: 'num' }, fmtDuration(p.uptime), p.stale && el('span', {}, ' ', badge(t('status.stale'), 'amber'))),
  el('td', { class: 'num', text: fmtBytes(p.memory) }),
  el('td', {}, health ? healthBadge(health) : button(t('action.check'), (e) => { e.stopPropagation(); check(p); }, { variant: 'tertiary', label: t('action.checkPort', { port: String(p.port) }) })),
  el('td', { class: 'actions' }, el('div', { class: 'row' },
    iconButton('external', t('action.openPort', { port: String(p.port) }), () => window.open(p.url || urlFor(p.port), '_blank', 'noreferrer')),
    iconButton('copy', t('action.copyUrl', { port: String(p.port) }), () => copyText(p.url || urlFor(p.port))),
    canPhone(p) && !p.userProtected && !p.protected && iconButton('share', t('shares.shareOf', { name: p.project?.name || p.name || `:${p.port}` }), () => openShareDialog(p.run ? { projectId: p.run.projectId } : { port: p.port })),
    canPhone(p) && iconButton('phone', t('ports.phoneOf', { name: p.project?.name || p.name || `:${p.port}` }), () => openOnPhone(p)),
    p.container ? el('button', { type: 'button', class: 'btn', 'data-size': 'small', on: { click: (e) => { e.stopPropagation(); stopContainer(p); } } }, t('action.stopContainer'))
      : p.protected ? el('span', { class: 'small muted', title: p.protected, text: t('ports.protected') })
      : el('button', { type: 'button', class: 'btn', 'data-size': 'small', 'aria-label': t('action.stopProcessOn', { port: String(p.port) }), on: { click: stop } }, t('action.stop')))));
}

// Dev servers bound to every interface (0.0.0.0, ::) or a LAN address can be reached by other devices.
function exposedBadge(p) {
  if (!p.exposed || isSystem(p)) return null;
  const b = badge(t('ports.lan'), 'amber');
  b.title = t('ports.exposedHint', { addresses: p.addresses.join(', ') });
  return el('span', {}, ' ', b);
}

async function stopContainer(p) {
  const c = p.container;
  const ok = await confirmStop({ title: t('dialog.containerTitle', { name: c.name }), text: t('dialog.containerText', { name: c.name, image: c.image }), ok: t('action.stopContainer') });
  if (!ok) return;
  try {
    await api('POST', '/api/docker/stop', { id: c.id });
    toast(t('toast.containerStopped', { name: c.name }));
  } catch (err) {
    toast(err.message, 'error');
  }
  refreshAll();
}

function healthBadge(h) {
  if (h.pending) return badge(t('health.checking'));
  if (h.ok) return badge(t('health.ok', { status: String(h.status), ms: h.ms }), h.status < 500 ? 'green' : 'amber');
  return badge(h.error.replace(/ \(timeout\)/, ''), h.error.startsWith('not an HTTP') ? null : 'red');
}

export async function check(p) {
  state.health.set(p.port, { pending: true });
  renderPorts();
  try {
    state.health.set(p.port, await api('GET', `/api/check?port=${p.port}`));
  } catch (err) {
    state.health.set(p.port, { ok: false, error: err.message });
  }
  renderPorts();
}

async function labelPort(p) {
  const value = await openDialog({ title: t('dialog.labelTitle', { port: String(p.port) }), ok: t('dialog.labelOk'), input: { label: t('dialog.labelInput'), value: p.label || '' } });
  if (value === null) return;
  try {
    await api('POST', '/api/labels', { port: p.port, label: value });
  } catch (err) {
    toast(err.message, 'error');
  }
  loadPorts();
}

// Label, note, health path, pin and protection of one port; saved with one button.
function portSettingsSection(p) {
  if (isSystem(p)) return null;
  const label = el('input', { value: p.label || '', maxlength: 80 });
  const note = el('textarea', { rows: 2, maxlength: 500, text: p.note || '' });
  const healthPath = el('input', { value: p.healthPath || '', placeholder: '/', spellcheck: 'false' });
  const pinned = el('input', { type: 'checkbox', checked: p.pinned });
  const protect = el('input', { type: 'checkbox', checked: p.userProtected });
  const row = (text, control) => el('label', { class: 'form-field' }, el('span', { class: 'form-label', text }), control);
  return el('div', { class: 'drawer-section settings-form' },
    el('h3', { text: t('portSettings.title') }),
    row(t('ports.label'), label),
    row(t('portSettings.note'), note),
    row(t('portSettings.healthPath'), healthPath),
    el('label', { class: 'form-check' }, pinned, el('span', { text: t('portSettings.pinned') })),
    el('label', { class: 'form-check' }, protect, el('span', {}, el('span', { text: t('portSettings.protect') }), el('span', { class: 'form-hint', text: t('portSettings.protectHint') }))),
    button(t('action.save'), async () => {
      try {
        await api('POST', '/api/ports/settings', {
          port: p.port, label: label.value, note: note.value.trim() || null, healthPath: healthPath.value.trim() || null,
          pinned: pinned.checked, protect: protect.checked,
        });
        state.health.delete(p.port);
        toast(t('portSettings.saved', { port: String(p.port) }));
      } catch (err) {
        toast(err.message, 'error');
      }
      loadPorts();
    }, { variant: 'primary' }));
}

// Dev servers can be opened on a phone: a project's server, or one whose terminal is gone.
// Other apps that happen to listen (Spotify, sync clients) get no button.
export const canPhone = (p) => !isSystem(p) && !p.container && !!(p.run || p.project || p.source === 'orphan');

// The QR code (or how to expose the server) in a dialog, one click from every place a dev
// server shows up: port rows, project cards, the Overview and the command palette.
export function openOnPhone(p) {
  const address = state.networks?.[0]?.address;
  const link = p.exposed && address ? `http://${address}:${p.port}/` : null;
  const content = link
    ? el('div', { class: 'phone-dialog' },
      el('img', { class: 'qr', src: `/api/qr?text=${encodeURIComponent(link)}`, width: 220, height: 220, alt: link }),
      el('a', { class: 'mono', href: link, target: '_blank', rel: 'noreferrer', text: link }),
      el('p', { class: 'small muted', text: t('ports.phoneHint') }))
    : el('p', { class: 'small', text: p.exposed ? t('tui.qrNoNetwork') : t('ports.phoneNotExposed') });
  return openDialog({ title: t('ports.phoneOf', { name: p.project?.name || p.name || `:${p.port}` }), content, ok: t('action.close'), info: true });
}

// A QR code to open a dev server on a phone on the same network.
function phoneSection(p) {
  if (isSystem(p) || p.container) return null;
  const address = state.networks?.[0]?.address;
  if (!p.exposed) return el('div', { class: 'drawer-section' }, el('h3', { text: t('ports.phone') }), el('p', { class: 'small muted', text: t('ports.phoneNotExposed') }));
  if (!address) return null;
  const link = `http://${address}:${p.port}/`;
  return el('div', { class: 'drawer-section phone' },
    el('h3', { text: t('ports.phone') }),
    el('img', { class: 'qr', src: `/api/qr?text=${encodeURIComponent(link)}`, width: 168, height: 168, alt: link }),
    el('a', { class: 'mono small', href: link, target: '_blank', rel: 'noreferrer', text: link }),
    el('p', { class: 'small muted', text: t('ports.phoneHint') }));
}

export async function killPort(p) {
  // A port the user protected always asks, even with confirmations turned off.
  const ok = p.userProtected
    ? await openDialog({ variant: 'error', title: t('dialog.protectedTitle', { port: String(p.port) }), text: t('dialog.protectedText', { name: p.name || t('common.unknownProcess'), pid: String(p.pid) }), ok: t('dialog.killOk') })
    : await confirmStop({
      title: t('dialog.killTitle', { port: String(p.port) }),
      text: t('dialog.killText', { name: p.name || t('common.unknownProcess'), pid: String(p.pid) }),
      ok: t('dialog.killOk'),
    });
  if (!ok) return;
  try {
    const r = await api('POST', '/api/kill', { port: p.port, pid: p.pid, override: !!p.userProtected });
    toast(t('toast.killed', { pid: String(p.pid), count: r.tree.length - 1 }));
  } catch (err) {
    toast(t('toast.killFailed', { pid: String(p.pid), error: err.message }), 'error');
  }
  state.health.delete(p.port);
  refreshAll();
}

// Stops several port owners, one process tree at a time (a tree can own several ports).
export async function killMany(list, kind) {
  const skipped = list.filter((p) => p.userProtected).length;
  if (skipped) toast(t('toast.skippedProtected', { count: skipped }));
  const targets = list.filter((p) => !p.protected && !p.userProtected).filter((p, i, a) => a.findIndex((x) => x.pid === p.pid) === i);
  if (!targets.length) return;
  const ok = await confirmStop({
    title: t(`dialog.killMany.${kind}`, { count: targets.length }),
    text: t('dialog.killManyText', { list: targets.slice(0, 8).map((p) => `${p.name || '?'} :${p.port}`).join(', ') + (targets.length > 8 ? ' …' : '') }),
    ok: t('dialog.killOk'),
  });
  if (!ok) return;
  let done = 0;
  for (const p of targets) {
    try {
      await api('POST', '/api/kill', { port: p.port, pid: p.pid });
      done++;
    } catch (err) {
      toast(t('toast.killFailed', { pid: String(p.pid), error: err.message }), 'error');
    }
  }
  if (done) toast(t('toast.killedMany', { count: done }));
  state.selected.clear();
  refreshAll();
}

// ---------- port details drawer ----------

function openDrawer(key) {
  state.detail = key;
  renderDrawer();
  renderPorts();
  $('drawer').querySelector('.icon-btn')?.focus();
}

export function closeDrawer() {
  if (!state.detail) return;
  state.detail = null;
  $('drawer').hidden = true;
  if (state.page === 'ports') renderPorts();
}

function renderDrawer() {
  const drawer = $('drawer');
  const p = (state.ports || []).find((x) => portKey(x) === state.detail);
  if (!p) {
    drawer.hidden = true;
    state.detail = null;
    return;
  }
  const health = state.health.get(p.port);
  const kv = (rows) => el('dl', { class: 'kv' }, rows.filter(Boolean).map(([k, v]) => [el('dt', { text: k }), el('dd', {}, v)]));
  drawer.hidden = false;
  keepFocus(drawer, () => drawer.replaceChildren(
    el('div', { class: 'drawer-head' },
      el('h2', { class: 'section-title', id: 'drawer-title', text: t('ports.details', { port: String(p.port) }) }),
      iconButton('x', t('action.close'), closeDrawer)),
    el('div', { class: 'drawer-section' },
      el('div', { class: 'row' },
        button(t('action.open'), () => window.open(urlFor(p.port), '_blank', 'noreferrer'), { iconName: 'external' }),
        button(t('action.copy'), () => copyText(urlFor(p.port)), { iconName: 'copy' }),
        button(t('action.label'), () => labelPort(p), { iconName: 'tag' }),
        p.container ? button(t('action.stopContainer'), () => stopContainer(p), { variant: 'error', iconName: 'stop' })
          : p.protected ? null : button(t('action.stop'), () => killPort(p), { variant: 'error', iconName: 'stop' })),
      p.protected && !p.container && el('p', { class: 'small muted', text: t('ports.protectedReason', { reason: p.protected }) }),
      p.exposed && !isSystem(p) && el('p', { class: 'small', text: t('ports.exposedHint', { addresses: p.addresses.join(', ') }) })),
    phoneSection(p),
    portSettingsSection(p),
    el('div', { class: 'drawer-section' }, kv([
      [t('ports.col.process'), p.name || t('common.unknownProcess')],
      [t('ports.pid'), el('span', { class: 'mono', text: String(p.pid ?? '—') })],
      [t('ports.ppid'), el('span', { class: 'mono', text: String(p.ppid ?? '—') })],
      [t('ports.col.source'), badge(t(`source.${p.source}`), SOURCE_TONE[p.source])],
      p.url && [t('ports.named'), el('a', { class: 'mono', href: p.url, target: '_blank', rel: 'noreferrer', text: p.url })],
      [t('ports.addresses'), el('span', { class: 'mono', text: p.addresses.join(', ') })],
      [t('ports.col.uptime'), [fmtDuration(p.uptime), p.stale ? ' ' : '', p.stale && badge(t('status.stale'), 'amber')]],
      [t('ports.col.memory'), fmtBytes(p.memory)],
      p.label && [t('ports.label'), p.label],
      p.container && [t('ports.container'), [el('div', { text: p.container.name }), el('div', { class: 'mono small muted', text: `${p.container.image} · ${p.container.id.slice(0, 12)}` })]],
      p.project && [t('ports.col.project'), [el('div', { text: p.project.name }), el('div', { class: 'mono small muted', text: p.project.path })]],
      p.run && [t('ports.startedBy'), t('ports.startedByScript', { script: p.run.script })],
    ])),
    el('div', { class: 'drawer-section' },
      el('div', { class: 'row spread' }, el('h3', { class: 'section-title', text: t('ports.col.http') }),
        button(health ? t('action.checkAgain') : t('action.check'), () => check(p).then(renderDrawer), { variant: 'tertiary' })),
      health && el('div', { class: 'gap-top' }, healthBadge(health))),
    (p.cmd || '') && el('div', { class: 'drawer-section' },
      el('div', { class: 'row spread' }, el('h3', { class: 'section-title', text: t('ports.command') }), iconButton('copy', t('action.copy'), () => copyText(p.cmd))),
      el('pre', { class: 'code-box', text: p.cmd }))));
}
