/* global LANGS, i18n, detectLang, loadLang, t, fmtNum, fmtBytes, fmtDuration, fmtRelative, fmtTime */
import { $, api, button, dot, el, emptyState, icon, keepFocus, matches, pageHead, pageShell, query, state, urlFor } from './core.js';

// ---------- network ----------

export function renderNetwork() {
  const page = $('page-network');
  const body = pageShell(page, 'network-body', () => [
    pageHead(t('network.title'), t('network.lede')),
    el('form', { class: 'card card-body form-row', autocomplete: 'off', on: { submit: scanSubmit } },
      el('div', { class: 'field' },
        el('label', { for: 'cidr', text: t('network.range') }),
        el('input', { id: 'cidr', placeholder: '192.168.1.0/24', spellcheck: 'false' })),
      el('button', { class: 'btn', 'data-variant': 'primary', type: 'submit', id: 'scan-button' })),
    el('p', { class: 'small muted', text: t('network.note') }),
  ]);
  if (!$('cidr').value && state.networks[0]) $('cidr').value = state.networks[0].cidr;
  const btn = $('scan-button');
  btn.disabled = state.scanning;
  btn.toggleAttribute('aria-busy', state.scanning);
  btn.replaceChildren(icon('wifi'), t(state.scanning ? 'network.scanning' : 'network.scan'));
  const interfaces = state.networks.length > 1 && el('div', { class: 'row' },
    el('span', { class: 'small muted', text: t('network.interfaces') }),
    state.networks.map((n) => button(`${n.interface} · ${n.cidr}`, () => { $('cidr').value = n.cidr; }, { variant: 'tertiary' })));
  // While scanning, keep the live view in place so the radar sweep is not restarted by refreshes.
  if (state.scanning && state.scanView && body.contains(state.scanView.root)) return updateScanView();
  keepFocus(body, () => body.replaceChildren(...[interfaces, networkBody()].filter(Boolean)));
}

// Live scan view: a radar with a blip per address that answered, and one dot per address in the range.
function buildScanView() {
  const sweep = el('div', { class: 'radar-sweep' });
  const radar = el('div', { class: 'radar', 'aria-hidden': 'true' }, sweep);
  const grid = el('div', { class: 'host-grid', 'aria-hidden': 'true' });
  const fill = el('span');
  const text = el('p', { class: 'scan-text', role: 'status' });
  const root = el('div', { class: 'card card-body scan-live', 'aria-busy': 'true' },
    radar,
    el('div', { class: 'scan-side' },
      el('div', { class: 'scan-head' }, el('strong', { text: t('network.scanning') }), el('span', { class: 'mono small muted', id: 'scan-elapsed' })),
      el('div', { class: 'meter-bar scan-bar' }, fill),
      text,
      grid));
  return { root, radar, grid, fill, text, blips: new Set(), started: Date.now() };
}

export function updateScanView() {
  const v = state.scanView;
  const p = state.scanProgress;
  if (!v) return;
  const hosts = p?.hosts ?? 0;
  if (v.grid.childElementCount !== hosts) v.grid.replaceChildren(...Array.from({ length: hosts }, () => el('i')));
  const probed = p ? Math.min(hosts, Math.floor(p.done / p.perHost)) : 0;
  const found = new Set(p?.found);
  [...v.grid.children].forEach((dot, i) => { dot.className = found.has(i) ? 'found' : i < probed ? 'done' : ''; });
  for (const i of found) {
    if (v.blips.has(i)) continue;
    v.blips.add(i);
    // Golden-angle spread: stable, evenly scattered positions for each address.
    const angle = (i * 137.508 * Math.PI) / 180;
    const radius = 18 + ((i * 7) % 27);
    const blip = el('span', { class: 'radar-blip' });
    blip.style.left = `${50 + radius * Math.cos(angle)}%`;
    blip.style.top = `${50 + radius * Math.sin(angle)}%`;
    v.radar.append(blip);
  }
  v.fill.style.width = `${p ? Math.round((p.done / p.total) * 100) : 0}%`;
  v.text.textContent = t('network.progress', { probed, hosts, found: found.size });
  const elapsed = $('scan-elapsed');
  if (elapsed) elapsed.textContent = `${fmtNum((Date.now() - v.started) / 1000, { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;
}

function networkBody() {
  const r = state.network;
  if (state.scanning) {
    state.scanView ??= buildScanView();
    updateScanView();
    return state.scanView.root;
  }
  if (!r) return null;
  if (r.error) return emptyState({ iconName: 'alert', tone: 'error', title: t('network.failed'), text: r.error });
  if (r.hosts.length === 0) return emptyState({ iconName: 'wifi', title: t('network.noneTitle'), text: t('network.noneText', { cidr: r.cidr }) });
  const q = query();
  const hosts = r.hosts.filter((h) => matches(q, h.host, h.hostname, h.ports.join(' ')));
  return el('div', {},
    el('p', { class: 'muted small', text: t('network.summary', { count: r.hosts.length, cidr: r.cidr, seconds: fmtNum(r.ms / 1000, { maximumFractionDigits: 1 }) }) }),
    el('div', { class: 'table-wrap' }, el('table', {},
      el('thead', {}, el('tr', {}, ['network.col.address', 'network.col.name', 'network.col.ports'].map((k) => el('th', { scope: 'col', text: t(k) })))),
      el('tbody', {}, hosts.map((h) => el('tr', {},
        el('td', { class: 'mono', text: h.host }),
        el('td', { text: h.hostname || '—' }),
        el('td', {}, el('span', { class: 'row' }, h.ports.map((port) => el('a', { class: 'port-link', href: urlFor(port, h.host), target: '_blank', rel: 'noreferrer', text: String(port) }))))))))));
}

async function scanSubmit(e) {
  e.preventDefault();
  if (state.scanning) return;
  const cidr = $('cidr').value.trim();
  state.scanning = true;
  state.scanProgress = null;
  state.scanView = null;
  renderNetwork();
  const tick = setInterval(updateScanView, 100);
  try {
    state.network = await api('POST', '/api/scan', { cidr: cidr || undefined });
  } catch (err) {
    state.network = { error: err.message };
  }
  clearInterval(tick);
  state.scanning = false;
  state.scanView = null;
  renderNetwork();
}
