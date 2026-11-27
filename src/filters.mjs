// PNG row filters and the per-row filter strategies we screen: one fixed filter for every row,
// minimum signed sum, lowest byte entropy, and brute force (each row's five trials compressed by
// zlib after the bytes already written, the smallest kept).
import { deflateSync } from 'node:zlib';

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = p > a ? p - a : a - p, pb = p > b ? p - b : b - p, pc = p > c ? p - c : c - p;
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** Row `cur` filtered by `type` into out; prev is the row above or null. */
export function filterRow(type, cur, prev, bpp, out) {
  const n = cur.length;
  if (type === 0) out.set(cur);
  else if (type === 1) for (let i = 0; i < n; i++) out[i] = cur[i] - (i >= bpp ? cur[i - bpp] : 0);
  else if (type === 2) for (let i = 0; i < n; i++) out[i] = cur[i] - (prev ? prev[i] : 0);
  else if (type === 3) for (let i = 0; i < n; i++) out[i] = cur[i] - (((i >= bpp ? cur[i - bpp] : 0) + (prev ? prev[i] : 0)) >> 1);
  else for (let i = 0; i < n; i++) {
    const a = i >= bpp ? cur[i - bpp] : 0, b = prev ? prev[i] : 0, c = prev && i >= bpp ? prev[i - bpp] : 0;
    out[i] = cur[i] - paeth(a, b, c);
  }
}

function signedSum(row) {
  let s = 0;
  for (let i = 0; i < row.length; i++) { const v = row[i]; s += v < 128 ? v : 256 - v; }
  return s;
}

const LOG = new Float64Array(65537);
for (let i = 1; i < LOG.length; i++) LOG[i] = i * Math.log2(i);
function entropy(row, hist) {
  hist.fill(0);
  for (let i = 0; i < row.length; i++) hist[row[i]]++;
  let s = 0;
  for (let i = 0; i < 256; i++) s -= LOG[hist[i]];
  return s + LOG[row.length];
}

/** All five filtered versions of every row: trials[t] is height x stride. */
export function allFiltered(samples, width, height, bpp) {
  const stride = width * bpp;
  const trials = [0, 1, 2, 3, 4].map(() => new Uint8Array(height * stride));
  for (let y = 0; y < height; y++) {
    const cur = samples.subarray(y * stride, (y + 1) * stride);
    const prev = y === 0 ? null : samples.subarray((y - 1) * stride, y * stride);
    for (let t = 0; t < 5; t++) filterRow(t, cur, prev, bpp, trials[t].subarray(y * stride, (y + 1) * stride));
  }
  return trials;
}

/** The raw IDAT data (filter byte + row) for a per-row choice of types. */
export function assemble(trials, types, height, stride) {
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = types[y];
    raw.set(trials[types[y]].subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return raw;
}

/** Per-row filter types by a cheap heuristic: 'minsum' or 'entropy'. */
export function heuristicTypes(trials, height, stride, kind) {
  const types = new Uint8Array(height);
  const hist = new Int32Array(256);
  for (let y = 0; y < height; y++) {
    let best = Infinity;
    for (let t = 0; t < 5; t++) {
      const row = trials[t].subarray(y * stride, (y + 1) * stride);
      const c = kind === 'minsum' ? signedSum(row) : entropy(row, hist);
      if (c < best) { best = c; types[y] = t; }
    }
  }
  return types;
}

/**
 * Band search: rows are taken `band` at a time; for each band all five filters are tried, each
 * compressed by zlib after the last 32 KiB already chosen, with `look` further rows of the same
 * filter appended so a filter that pays off just below the band counts too. Screenshots change
 * character in horizontal strips (title bars, text, gradients), so a band beats a single row:
 * one row is too short for zlib to price fairly, and long matches run across rows. Priced at zlib
 * level 6: about 4x faster than level 9 and it ranks the bands nearly the same (i004 even better).
 */
export function bandTypes(trials, height, stride, { band = 8, look = 8, level = 6 } = {}) {
  const rs = stride + 1;
  const types = new Uint8Array(height);
  const raw = new Uint8Array(height * rs);
  const probe = new Uint8Array((band + look) * rs);
  for (let y = 0; y < height; y += band) {
    const yEnd = Math.min(height, y + band), yL = Math.min(height, yEnd + look);
    const dict = raw.subarray(Math.max(0, y * rs - 32768), y * rs);
    const opts = dict.length ? { level, memLevel: 9, dictionary: dict } : { level, memLevel: 9 };
    let best = Infinity, bt = 0;
    for (let t = 0; t < 5; t++) {
      for (let r = y; r < yL; r++) {
        probe[(r - y) * rs] = t;
        probe.set(trials[t].subarray(r * stride, (r + 1) * stride), (r - y) * rs + 1);
      }
      const c = deflateSync(probe.subarray(0, (yL - y) * rs), opts).length;
      if (c < best) { best = c; bt = t; }
    }
    for (let r = y; r < yEnd; r++) {
      types[r] = bt;
      raw[r * rs] = bt;
      raw.set(trials[bt].subarray(r * stride, (r + 1) * stride), r * rs + 1);
    }
  }
  return types;
}

/**
 * One refinement pass over a choice of types: each band is re-chosen with the rows below it as
 * they are actually chosen now (not as the same filter), so a band that helps or hurts its
 * neighbours below is priced fairly.
 */
export function refineTypes(trials, types0, height, stride, { band = 8, look = 8, level = 6 } = {}) {
  const rs = stride + 1;
  const types = Uint8Array.from(types0);
  const raw = assemble(trials, types, height, stride);
  const probe = new Uint8Array((band + look) * rs);
  for (let y = 0; y < height; y += band) {
    const yEnd = Math.min(height, y + band), yL = Math.min(height, yEnd + look);
    const dict = raw.subarray(Math.max(0, y * rs - 32768), y * rs);
    const opts = dict.length ? { level, memLevel: 9, dictionary: dict } : { level, memLevel: 9 };
    probe.set(raw.subarray(yEnd * rs, yL * rs), (yEnd - y) * rs);
    let best = Infinity, bt = types[y];
    for (let t = 0; t < 5; t++) {
      for (let r = y; r < yEnd; r++) {
        probe[(r - y) * rs] = t;
        probe.set(trials[t].subarray(r * stride, (r + 1) * stride), (r - y) * rs + 1);
      }
      const c = deflateSync(probe.subarray(0, (yL - y) * rs), opts).length;
      if (c < best || (c === best && t === types[y])) { best = c; bt = t; }
    }
    for (let r = y; r < yEnd; r++) {
      types[r] = bt;
      raw[r * rs] = bt;
      raw.set(trials[bt].subarray(r * stride, (r + 1) * stride), r * rs + 1);
    }
  }
  return types;
}

/** Brute force: each row's five trials compressed after up to `context` bytes already chosen. */
export function bruteTypes(trials, height, stride, { context = 32768, level = 9, look = 0 } = {}) {
  const types = new Uint8Array(height);
  const raw = new Uint8Array(height * (stride + 1));
  const row = new Uint8Array(stride + 1);
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    const before = raw.subarray(Math.max(0, at - context), at);
    let best = Infinity;
    for (let t = 0; t < 5; t++) {
      row[0] = t;
      row.set(trials[t].subarray(y * stride, (y + 1) * stride), 1);
      let probe = row;
      if (look > 0 && y + 1 < height) {
        // Look ahead: append the next row filtered the same way, so a filter that helps the row below counts.
        const ext = new Uint8Array((stride + 1) * 2);
        ext.set(row, 0);
        ext[stride + 1] = t;
        ext.set(trials[t].subarray((y + 1) * stride, (y + 2) * stride), stride + 2);
        probe = ext;
      }
      const opts = before.length ? { level, memLevel: 9, dictionary: before } : { level, memLevel: 9 };
      const c = deflateSync(probe, opts).length;
      if (c < best) { best = c; types[y] = t; }
    }
    raw[at] = types[y];
    raw.set(trials[types[y]].subarray(y * stride, (y + 1) * stride), at + 1);
  }
  return types;
}
