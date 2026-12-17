// Forms and the command palette for the terminal UI. Pure: state in, lines out, and key handlers
// that change the state (saving is left to the caller's onSave / run).
import { paint, fit, width } from './term.js';
import { t as tr } from './i18n.js';

/**
 * @typedef {{ key: string, label: string, type: 'bool' | 'text' | 'number' | 'choice', value: any, options?: [any, string][], hint?: string, secret?: boolean }} Field
 * @typedef {{ title: string, fields: Field[], sel: number, onSave: (values: Record<string, any>) => any }} Form
 */

export function formValues(form) {
  return Object.fromEntries(form.fields.map((f) => [f.key, f.value]));
}

function shown(f) {
  if (f.type === 'bool') return f.value ? paint('green', `[x] ${tr('tui.form.on')}`) : paint('gray', `[ ] ${tr('tui.form.off')}`);
  if (f.type === 'choice') return `‹ ${(f.options.find(([v]) => v === f.value) ?? f.options[0])[1]} ›`;
  if (f.value === '' || f.value == null) return paint('gray', '—');
  return f.secret ? '•'.repeat(Math.min(12, String(f.value).length)) : String(f.value);
}

/** @param {Form} form */
export function formView(form, W, H) {
  const labelW = Math.min(30, Math.max(12, ...form.fields.map((f) => width(f.label) + 2)));
  const out = ['', `  ${paint('bold', form.title)}`, ''];
  form.fields.forEach((f, i) => {
    const on = i === form.sel;
    out.push(`${on ? paint('yellow', ' ▌') : '  '}${paint(on ? 'bold' : 'reset', fit(f.label, labelW))} ${fit(shown(f), Math.max(8, W - labelW - 6))}`);
    if (on && f.hint) out.push(paint('gray', `    ${fit(f.hint, W - 6)}`));
  });
  out.push('', paint('gray', `  ${tr('tui.form.keys')}`));
  return out.slice(0, H);
}

/**
 * Handles a key in a form. Returns 'save', 'cancel', { prompt: Field } (the caller asks for text)
 * or null when the key changed nothing outside the form.
 * @param {Form} form
 */
export function formKey(form, str, key) {
  const f = form.fields[form.sel];
  if (key.name === 'escape') return 'cancel';
  if (key.name === 'up') form.sel = Math.max(0, form.sel - 1);
  else if (key.name === 'down' || key.name === 'tab') form.sel = Math.min(form.fields.length - 1, form.sel + 1);
  else if (str === 's' || (key.ctrl && key.name === 's')) return 'save';
  else if (f.type === 'bool' && (key.name === 'return' || key.name === 'space' || str === ' ')) f.value = !f.value;
  else if (f.type === 'choice' && ['return', 'right', 'left', 'space'].includes(key.name)) {
    const i = f.options.findIndex(([v]) => v === f.value);
    f.value = f.options[(i + (key.name === 'left' ? -1 : 1) + f.options.length) % f.options.length][0];
  } else if ((f.type === 'text' || f.type === 'number') && key.name === 'return') return { prompt: f };
  return null;
}

// ---------- command palette ----------

/** @param {{ query: string, sel: number, commands: { label: string, group?: string, run: () => any }[] }} p */
export function paletteMatches(p) {
  const words = p.query.toLowerCase().split(/\s+/).filter(Boolean);
  return p.commands.filter((c) => words.every((w) => `${c.label} ${c.group ?? ''}`.toLowerCase().includes(w)));
}

export function paletteView(p, W, H) {
  const list = paletteMatches(p);
  const sel = Math.min(p.sel, Math.max(0, list.length - 1));
  const out = ['', `  ${paint('yellow', ':')} ${p.query}${paint('yellow', '▏')}`, ''];
  const start = Math.max(0, Math.min(sel - Math.floor((H - 5) / 2), list.length - (H - 5)));
  list.slice(start, start + H - 5).forEach((c, i) => {
    const on = start + i === sel;
    out.push(`${on ? paint('yellow', ' ▌') : '  '}${paint(on ? 'bold' : 'reset', fit(c.label, Math.max(10, W - 26)))} ${paint('gray', fit(c.group ?? '', 20))}`);
  });
  if (!list.length) out.push(paint('gray', `  ${tr('tui.palette.none')}`));
  out.push('', paint('gray', `  ${tr('tui.palette.keys')}`));
  return out.slice(0, H);
}

/** Returns 'close', { run } or null. */
export function paletteKey(p, str, key) {
  const list = paletteMatches(p);
  if (key.name === 'escape') return 'close';
  if (key.name === 'return') return list[Math.min(p.sel, list.length - 1)] ? { run: list[Math.min(p.sel, list.length - 1)].run } : 'close';
  if (key.name === 'up') p.sel = Math.max(0, p.sel - 1);
  else if (key.name === 'down') p.sel = Math.min(list.length - 1, p.sel + 1);
  else if (key.name === 'backspace') {
    p.query = p.query.slice(0, -1);
    p.sel = 0;
  } else if (str && !key.ctrl && !key.meta && str >= ' ') {
    p.query += str;
    p.sel = 0;
  }
  return null;
}
