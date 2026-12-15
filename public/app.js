'use strict';
// Temporary minimal panel (Phase 2). Replaced by the full UI in Phase 4.

const token = document.querySelector('meta[name="localhub-token"]').content;
const statusEl = document.getElementById('status');
const table = document.getElementById('ports');
const tbody = table.querySelector('tbody');

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json', 'X-LocalHub-Token': token } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '-';
  return td;
}

async function load() {
  statusEl.textContent = 'Loading…';
  try {
    const { ports } = await api('GET', '/api/ports');
    tbody.replaceChildren(...ports.map((p) => {
      const tr = document.createElement('tr');
      tr.append(cell(p.port), cell(p.pid), cell(p.name), cell(p.cmd));
      const actions = document.createElement('td');
      if (p.protected) actions.textContent = 'Protected';
      else {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Stop';
        btn.setAttribute('aria-label', `Stop ${p.name || 'process'} on port ${p.port}`);
        btn.addEventListener('click', () => stop(p));
        actions.append(btn);
      }
      tr.append(actions);
      return tr;
    }));
    table.hidden = ports.length === 0;
    statusEl.textContent = ports.length ? `${ports.length} listening ports` : 'No listening ports.';
  } catch (err) {
    table.hidden = true;
    statusEl.textContent = `Could not load ports: ${err.message}`;
  }
}

async function stop(p) {
  if (!confirm(`Stop ${p.name || 'process'} (PID ${p.pid}) on port ${p.port} and its child processes?`)) return;
  try {
    await api('POST', '/api/kill', { port: p.port, pid: p.pid });
  } catch (err) {
    statusEl.textContent = `Could not stop PID ${p.pid}: ${err.message}`;
    return;
  }
  load();
}

document.getElementById('refresh').addEventListener('click', load);
load();
