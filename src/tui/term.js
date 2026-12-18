// Small terminal toolkit: escape sequences, display width, fitting text into cells, formatting.
import { styleText } from 'node:util';

export const SCREEN = {
  enter: '\x1b[?1049h\x1b[?25l', // alternate screen, hidden cursor
  leave: '\x1b[?25h\x1b[?1049l',
  home: '\x1b[H',
  clearLine: '\x1b[K',
  clearBelow: '\x1b[J',
};

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
// East Asian wide characters and emoji take two terminal cells.
const WIDE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;

export const strip = (s) => String(s).replace(ANSI, '');

export function width(s) {
  let w = 0;
  for (const ch of strip(s)) w += WIDE.test(ch) ? 2 : ch < ' ' ? 0 : 1;
  return w;
}

// Plain text cut to `n` cells (with an ellipsis) and padded to exactly `n`.
export function fit(s, n, align = 'left') {
  const text = strip(s).replace(/[\t\r\n]/g, ' ');
  if (n <= 0) return '';
  let out = '';
  let w = 0;
  if (width(text) > n) {
    for (const ch of text) {
      const cw = WIDE.test(ch) ? 2 : 1;
      if (w + cw > n - 1) break;
      out += ch;
      w += cw;
    }
    out += '…';
    w += 1;
  } else {
    out = text;
    w = width(text);
  }
  const pad = ' '.repeat(Math.max(0, n - w));
  return align === 'right' ? pad + out : out + pad;
}

// Colours follow the terminal: none when stdout is not a TTY or NO_COLOR is set.
// 'accent' is the panel's blue (Geist blue, #52a8ff on dark): exact where the terminal shows 24-bit
// colour, the nearest of the 16 colours elsewhere.
const env = process.env;
const TRUECOLOR = /truecolor|24bit/i.test(env.COLORTERM || '') || !!env.WT_SESSION || ['vscode', 'iTerm.app', 'WezTerm', 'ghostty'].includes(env.TERM_PROGRAM || '');
export function paint(format, text) {
  const formats = [format].flat();
  if (!formats.includes('accent')) return styleText(format, String(text), { stream: process.stdout });
  const rest = formats.filter((f) => f !== 'accent');
  const base = rest.length ? styleText(/** @type {any} */ (rest), String(text), { stream: process.stdout }) : String(text);
  if (styleText('blue', 'x', { stream: process.stdout }) === 'x') return base; // colours are off
  return TRUECOLOR ? `\x1b[38;2;82;168;255m${base}\x1b[39m` : styleText('blueBright', base, { stream: process.stdout });
}

// Left and right parts on one line of `n` cells; the right part wins when space is short.
export function spread(left, right, n) {
  const gap = n - width(left) - width(right);
  return gap >= 1 ? left + ' '.repeat(gap) + right : left;
}

export function formatBytes(n) {
  return n == null ? '-' : n >= 1 << 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20)} MB`;
}

export function formatUptime(s) {
  if (s == null) return '-';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
export const spinner = (t) => SPINNER[Math.floor(t / 80) % SPINNER.length];

// Progress bar; with `fraction` null it shows a moving highlight (unknown progress).
export function bar(fraction, n, t) {
  if (fraction == null) {
    const pos = Math.floor(t / 60) % (n + 6);
    let s = '';
    for (let i = 0; i < n; i++) s += i >= pos - 6 && i < pos ? paint('accent', '━') : paint('gray', '━');
    return s;
  }
  const done = Math.round(Math.min(1, Math.max(0, fraction)) * n);
  return paint('accent', '━'.repeat(done)) + paint('gray', '━'.repeat(n - done));
}
