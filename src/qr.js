// QR codes for "open on a phone": byte mode, error correction level M, versions 1 to 10 (up to
// 213 bytes, plenty for http://192.168.x.x:port/). Follows ISO/IEC 18004.

// Per version (index 1-10): data codewords in each block, and EC codewords per block, level M.
const BLOCKS = [null, [[16]], [[28]], [[44]], [[32, 32]], [[43, 43]], [[27, 27, 27, 27]], [[31, 31, 31, 31]],
  [[38, 38, 39, 39]], [[36, 36, 36, 37, 37]], [[43, 43, 43, 43, 44]]];
const EC_PER_BLOCK = [null, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// ---------- Reed-Solomon over GF(256), polynomial 0x11D ----------

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++, x = (x << 1) ^ (x & 0x80 ? 0x11d : 0)) {
  EXP[i] = x;
  LOG[x] = i;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** The `n` error correction codewords for `data`. */
export function ecCodewords(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= mul(c, EXP[i]);
    });
    gen = next;
  }
  const rem = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    if (f) for (let j = 1; j < gen.length; j++) rem[i + j] ^= mul(gen[j], f);
  }
  return rem.slice(data.length);
}

// ---------- BCH codes for format and version information ----------

// value followed by its BCH remainder (`degree` bits) for the generator `poly`.
function bch(value, poly, degree) {
  let rem = value;
  for (let i = 0; i < degree; i++) rem = (rem << 1) ^ ((rem >>> (degree - 1)) * poly);
  return (value << degree) | (rem & ((1 << degree) - 1));
}
/** The 15 format bits for level M (bits 00) and a mask (0-7). */
export const formatBits = (mask) => bch(mask, 0x537, 10) ^ 0x5412;
const versionBits = (version) => bch(version, 0x1f25, 12);

// ---------- encoding ----------

function codewords(bytes, version) {
  const capacity = BLOCKS[version].flat().reduce((a, b) => a + b, 0);
  const bits = [];
  const push = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Split into blocks, add EC to each, then interleave data and EC column by column.
  const blocks = [];
  let at = 0;
  for (const size of BLOCKS[version][0]) {
    const block = data.slice(at, at + size);
    at += size;
    blocks.push({ data: block, ec: ecCodewords(block, EC_PER_BLOCK[version]) });
  }
  const out = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.data.length)); i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
  for (let i = 0; i < EC_PER_BLOCK[version]; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

function build(version, words, mask) {
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, dark) => { grid[r][c] = dark; fixed[r][c] = true; };

  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const [rr, cc] = [r0 + r, c0 + c];
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(rr, cc, r >= 0 && r <= 6 && c >= 0 && c <= 6 && ring !== 2);
    }
  }
  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const last = ALIGN[version].length - 1;
  ALIGN[version].forEach((r, i) => ALIGN[version].forEach((c, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // finder corners
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }));

  // Format information: one copy around the top-left finder, one split between the others.
  const format = formatBits(mask);
  const bit = (i) => ((format >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6));
  set(8, 8, bit(7));
  set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) set(8, size - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, bit(i));
  set(size - 8, 8, true); // the dark module

  if (version >= 7) {
    const v = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((v >> i) & 1) === 1;
      set(size - 11 + (i % 3), Math.floor(i / 3), bit);
      set(Math.floor(i / 3), size - 11 + (i % 3), bit);
    }
  }

  const masks = [
    (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const bits = words.flatMap((w) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => ((w >> i) & 1) === 1));
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing column
    const up = ((right + 1) & 2) === 0;
    for (let n = 0; n < size; n++) {
      const r = up ? size - 1 - n : n;
      for (const c of [right, right - 1]) {
        if (fixed[r][c]) continue;
        grid[r][c] = (bits[k++] ?? false) !== masks[mask](r, c);
      }
    }
  }
  return grid;
}

// ISO penalty rules: runs, 2x2 blocks, finder-like patterns, dark/light balance.
function penalty(grid) {
  const size = grid.length;
  let score = 0;
  const lines = [...grid, ...grid[0].map((_, c) => grid.map((row) => row[c]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const s = line.map((d) => (d ? 1 : 0)).join('');
    score += 40 * ((s.match(/(?=10111010000|00001011101)/g) || []).length);
  }
  for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
    const d = grid[r][c];
    if (grid[r][c + 1] === d && grid[r + 1][c] === d && grid[r + 1][c + 1] === d) score += 3;
  }
  const dark = grid.flat().filter(Boolean).length;
  score += 10 * Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5);
  return score;
}

/** The QR code for `text` as rows of modules (true = dark), without the quiet zone. */
export function qr(text) {
  const bytes = [...Buffer.from(text, 'utf8')];
  const version = BLOCKS.findIndex((b, v) => b && b.flat().reduce((x, y) => x + y, 0) >= bytes.length + (v < 10 ? 2 : 3));
  if (version < 1) throw new Error('Text too long for a QR code');
  const words = codewords(bytes, version);
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const grid = build(version, words, mask);
    const score = penalty(grid);
    if (!best || score < best.score) best = { grid, score };
  }
  return best.grid;
}

/** An SVG image of the code with a 4-module quiet zone. */
export function qrSvg(text) {
  const grid = qr(text);
  const size = grid.length + 8;
  let path = '';
  grid.forEach((row, r) => row.forEach((dark, c) => { if (dark) path += `M${c + 4} ${r + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** The code as text for a terminal: two module rows per line; light modules drawn, so it reads on a dark background. */
export function qrBlocks(text) {
  const grid = qr(text);
  const quiet = 2;
  const size = grid.length + quiet * 2;
  const light = (r, c) => {
    const [rr, cc] = [r - quiet, c - quiet];
    return rr < 0 || cc < 0 || rr >= grid.length || cc >= grid.length || !grid[rr][cc];
  };
  const lines = [];
  for (let r = 0; r < size; r += 2) {
    let line = '';
    for (let c = 0; c < size; c++) {
      const top = light(r, c);
      const bottom = r + 1 < size ? light(r + 1, c) : false;
      line += top && bottom ? '█' : top ? '▀' : bottom ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines;
}
