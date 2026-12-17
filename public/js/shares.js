/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, badge, button, copyText, el, emptyState, iconButton, isSystem, keepFocus, openDialog, pageHead, runningRuns, state, toast } from './core.js';

// ---------- shares (Cloudflare Tunnel) ----------

export async function loadShares() {
  try {
    state.shares = await api('GET', '/api/shares');
  } catch (err) {
    toast(err.message, 'error');
  }
  if (state.page === 'shares') renderShares();
}

// Sharing runs through cloudflared. When it is missing: one short explanation, one button, a
// progress bar, and then on to what the user wanted. Returns true when cloudflared is ready.
let downloading = null;
// explained: the Shares page already shows the explanation next to its button, so no dialog then.
export async function getCloudflared({ explained = false } = {}) {
  const info = state.shares;
  if (!info?.canDownload) {
    toast(`${t('shares.noCloudflared')} ${info?.installHint ?? ''}`, 'error');
    return false;
  }
  if (!downloading) {
    if (!explained && !(await openDialog({ title: t('shares.needModule'), text: t('shares.needModuleText'), ok: t('shares.download') }))) return false;
    const bar = el('progress', { max: 1, value: 0, 'aria-label': t('shares.downloading') });
    const label = el('span', { text: t('shares.downloading') });
    const node = el('div', { class: 'toast toast-progress', role: 'status' }, label, bar);
    $('toasts').append(node);
    const onProgress = (e) => {
      const { received, total } = JSON.parse(e.data);
      if (total) bar.value = received / total;
      label.textContent = `${t('shares.downloading')} ${fmtBytes(received)}${total ? ` / ${fmtBytes(total)}` : ''}`;
    };
    state.events?.addEventListener('cloudflared', onProgress);
    downloading = api('POST', '/api/cloudflared/install')
      .then(() => { toast(t('shares.downloaded'), 'ok'); return true; }, (err) => { toast(err.message, 'error'); return false; })
      .finally(async () => {
        state.events?.removeEventListener('cloudflared', onProgress);
        node.remove();
        downloading = null;
        await loadShares();
      });
  }
  return downloading;
}

// Dev servers that can be shared: running projects and ports that are not LocalHub, system or protected.
const shareablePorts = () => (state.ports || []).filter((p) => !isSystem(p) && !p.protected && !p.userProtected && !!(p.run || p.project || p.source === 'orphan'));
const field = (label, control, hint) => el('label', { class: 'form-field' }, el('span', { class: 'form-label', text: label }), control, hint && el('span', { class: 'form-hint', text: hint }));

/** The share dialog; `preset` is { projectId } or { port }. */
export async function openShareDialog(preset = {}) {
  if (!state.shares) await loadShares();
  if (!state.shares?.cloudflared && !(await getCloudflared())) return;
  const info = state.shares;
  const projects = runningRuns().map((r) => r.project).filter((p, i, a) => a.findIndex((x) => x.id === p.id) === i);
  const targets = [
    ...projects.map((p) => [`p:${p.id}`, p.name]),
    ...shareablePorts().filter((x) => !x.run).map((x) => [`port:${x.port}`, `:${x.port} · ${x.project?.name || x.label || x.name || '?'}`]),
  ];
  const presetKey = preset.projectId ? `p:${preset.projectId}` : preset.port ? `port:${preset.port}` : targets[0]?.[0];
  const what = el('select', {}, targets.map(([v, text]) => el('option', { value: v, selected: v === presetKey, text })));
  const kind = el('select', {}, el('option', { value: 'quick', text: t('shares.kindQuick') }), info.token && el('option', { value: 'domain', text: t('shares.kindDomain') }));
  const listId = 'share-hosts';
  const hostname = el('input', { placeholder: 'demo.example.com', list: listId, spellcheck: 'false' });
  const hostField = field(t('shares.hostname'), hostname);
  hostField.hidden = true;
  kind.addEventListener('change', () => { hostField.hidden = kind.value !== 'domain'; });
  const passMode = el('select', {}, ['none', 'generate', 'custom'].map((v) => el('option', { value: v, selected: v === 'generate', text: t(`shares.password.${v}`) })));
  const custom = el('input', { type: 'text', minlength: 4, maxlength: 128, autocomplete: 'off', hidden: true });
  passMode.addEventListener('change', () => { custom.hidden = passMode.value !== 'custom'; });
  const expires = el('select', {}, [[60, t('shares.hours', { count: 1 })], [15, t('shares.minutes', { count: 15 })], [480, t('shares.hours', { count: 8 })], [1440, t('shares.day')], ['', t('shares.never')]]
    .map(([v, text]) => el('option', { value: String(v), text })));
  const viewOnly = el('input', { type: 'checkbox' });

  const content = el('div', { class: 'settings-form' },
    el('p', { class: 'share-warning small', text: t('shares.warning') }),
    field(t('shares.what'), what),
    field(t('shares.kind'), kind),
    hostField,
    el('datalist', { id: listId }, (info.hostnames || []).map((h) => el('option', { value: h.hostname }))),
    field(t('shares.passwordLabel'), el('div', { class: 'row' }, passMode, custom)),
    field(t('shares.expires'), expires),
    el('label', { class: 'form-check' }, viewOnly, el('span', { text: t('shares.viewOnly') })));
  if (!targets.length) return toast(t('shares.nothingRunning'), 'error');
  if (!(await openDialog({ title: t('shares.dialogTitle'), content, ok: t('shares.start') }))) return;

  const [type, id] = what.value.split(/:(.*)/);
  const body = {
    ...(type === 'p' ? { projectId: id } : { port: Number(id) }),
    kind: kind.value, hostname: hostname.value.trim() || undefined,
    password: passMode.value === 'generate' ? true : passMode.value === 'custom' ? custom.value : null,
    expiresIn: expires.value ? Number(expires.value) : null,
    viewOnly: viewOnly.checked,
  };
  toast(t('shares.starting'));
  try {
    const { share } = await api('POST', '/api/shares', body);
    await copyText(share.url);
    toast(t('shares.started', { name: share.name, url: share.url }));
  } catch (err) {
    toast(err.message, 'error');
  }
  await loadShares();
  if (state.page !== 'shares') location.hash = 'shares';
}

async function stopShare(s) {
  await api('POST', '/api/shares/stop', { id: s.id }).catch((err) => toast(err.message, 'error'));
  toast(t('shares.stopped', { name: s.name }));
  loadShares();
}

function shareCard(s) {
  const expires = s.expiresAt ? t('shares.expiresIn', { time: fmtRelative(s.expiresAt) }) : t('shares.noExpiry');
  return el('li', { class: 'card share' },
    el('div', { class: 'row spread' },
      el('div', { class: 'grow' },
        el('div', { class: 'row' }, el('strong', { text: s.name }), badge(s.kind === 'domain' ? t('shares.kindDomainShort') : 'trycloudflare'), s.viewOnly && badge(t('shares.viewOnlyBadge'), 'blue')),
        el('a', { class: 'mono host-link', href: s.url, target: '_blank', rel: 'noreferrer', text: s.url })),
      el('div', { class: 'row nowrap' },
        iconButton('copy', t('shares.copyLink'), () => copyText(s.url)),
        button(t('shares.stop'), () => stopShare(s), { variant: 'error', iconName: 'stop' }))),
    el('div', { class: 'row small muted share-meta' },
      s.password && el('span', {}, t('shares.passwordIs'), ' ', el('code', { text: s.password }), ' ', iconButton('copy', t('shares.copyPassword'), () => copyText(s.password))),
      el('span', { text: expires }),
      el('span', { text: t('shares.requests', { count: s.stats.requests }) })),
    el('details', {},
      el('summary', { text: t('shares.activity') }),
      s.stats.recent.length
        ? el('ul', { class: 'share-log mono small' }, s.stats.recent.map((r) => el('li', {}, el('span', { text: fmtTime(r.t) }), el('span', { text: r.method }), el('span', { class: 'grow', text: r.path }), el('span', { text: String(r.status) }))))
        : el('p', { class: 'small muted', text: t('shares.noRequests') })));
}

function domainCard(info) {
  const token = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', 'aria-label': t('shares.tokenLabel'), placeholder: 'eyJh…' });
  return el('section', { class: 'card card-body' },
    el('h3', { text: t('shares.domain') }),
    el('p', { class: 'small muted', text: t('shares.domainText', { port: String(info.domainPort) }) }),
    el('p', { class: 'small' }, badge(info.token ? t('shares.tokenSet') : t('shares.tokenNone'), info.token ? 'green' : null)),
    el('div', { class: 'row' }, token,
      button(t('shares.saveToken'), async () => {
        try {
          await api('POST', '/api/tunnel', { token: token.value });
          toast(t('shares.tokenSaved'));
        } catch (err) {
          toast(err.message, 'error');
        }
        loadShares();
      }, { variant: 'primary' }),
      info.token && button(t('shares.forgetToken'), async () => {
        await api('POST', '/api/tunnel', { forget: true }).catch(() => {});
        toast(t('shares.tokenForgotten'));
        loadShares();
      }, { variant: 'tertiary' })));
}

export function renderShares() {
  const page = $('page-shares');
  if (state.shares === undefined) {
    state.shares = null;
    loadShares();
  }
  const info = state.shares;
  keepFocus(page, () => page.replaceChildren(
    pageHead(t('shares.title'), t('shares.lede'), info && button(t('shares.new'), () => openShareDialog(), { variant: 'primary', iconName: 'plus' })),
    ...[!info ? el('div', { class: 'card card-body', 'aria-busy': 'true' }, el('div', { class: 'skeleton' }))
      : !info.cloudflared ? el('section', { class: 'card card-body' },
        el('h3', { text: t('shares.needModule') }),
        el('p', { class: 'small', text: t('shares.needModuleText') }),
        info.canDownload ? el('div', { class: 'row' }, button(t('shares.download'), async () => { if (await getCloudflared({ explained: true })) openShareDialog(); }, { variant: 'primary', iconName: 'download' }))
          : el('div', { class: 'row' }, el('code', { class: 'mono', text: info.installHint }), iconButton('copy', t('action.copy'), () => copyText(info.installHint))))
        : [
          info.shares.length ? el('ul', { class: 'shares' }, info.shares.map(shareCard)) : emptyState({ iconName: 'share', title: t('shares.empty'), text: t('shares.emptyText') }),
          domainCard(info),
        ]].flat()));
}
