// Optimal parse: shortest path over positions where each edge is a literal or a match, priced by a
// cost model (bits per literal, per length, per distance code). Produces an LZ77 symbol stream.
import { LEN_SYM, LEN_EXTRA, DIST_SYM, DIST_EXTRA } from './tables.mjs';

const JUMP = false;
export let DENSE = 18;
export function setDense(v) { DENSE = v; }
// NEXT_END[l]: the smallest length >= l that is the last length of its length code (258 caps).
const NEXT_END = new Uint16Array(260);
NEXT_END[259] = 259;
for (let l = 258; l >= 3; l--) NEXT_END[l] = (l === 258 || LEN_SYM[l + 1] !== LEN_SYM[l]) ? l : NEXT_END[l + 1];

/** A cost model from symbol statistics: entropy bits per symbol plus extra bits. */
export function modelFromStats(ll, dd) {
  let tl = 0, td = 0;
  for (let i = 0; i < 286; i++) tl += ll[i];
  for (let i = 0; i < 30; i++) td += dd[i];
  const lit = new Float32Array(256);
  const len = new Float32Array(259);
  const dist = new Float32Array(30);
  const bits = (c, t) => (c > 0 ? Math.log2(t / c) : Math.log2(t + 1) + 1);
  for (let i = 0; i < 256; i++) lit[i] = bits(ll[i], tl);
  for (let l = 3; l <= 258; l++) { const s = LEN_SYM[l]; len[l] = bits(ll[257 + s], tl) + LEN_EXTRA[s]; }
  for (let s = 0; s < 30; s++) dist[s] = (td > 0 ? bits(dd[s], td) : 5) + DIST_EXTRA[s];
  return { lit, len, dist };
}

/** A cost model from code lengths (actual Huffman bits). */
export function modelFromLengths(llLen, dLen) {
  const lit = new Float32Array(256), len = new Float32Array(259), dist = new Float32Array(30);
  for (let i = 0; i < 256; i++) lit[i] = llLen[i] || 15;
  for (let l = 3; l <= 258; l++) { const s = LEN_SYM[l]; len[l] = (llLen[257 + s] || 15) + LEN_EXTRA[s]; }
  for (let s = 0; s < 30; s++) dist[s] = (dLen[s] || 15) + DIST_EXTRA[s];
  return { lit, len, dist };
}

/** The fixed starting model: literals 8 bits, lengths 7-8 + extra, distances 5 + extra. */
export function fixedModel() {
  const lit = new Float32Array(256).fill(8.5), len = new Float32Array(259), dist = new Float32Array(30);
  for (let l = 3; l <= 258; l++) { const s = LEN_SYM[l]; len[l] = 7 + LEN_EXTRA[s]; }
  for (let s = 0; s < 30; s++) dist[s] = 5 + DIST_EXTRA[s];
  return { lit, len, dist };
}

/**
 * Shortest path over data[s, e) with the matches from findMatches. Returns {lit: Uint16Array (literal or length),
 * dst: Uint16Array (0 for a literal), count}.
 */
export function optimalParse(data, matches, s, e, model, work) {
  const n = e - s;
  const { lit, len, dist } = model;
  const { start, pairs } = matches;
  const cost = work.cost.length > n ? work.cost : (work.cost = new Float64Array(n + 1));
  const fromL = work.fromL.length > n ? work.fromL : (work.fromL = new Uint16Array(n + 1));
  const fromD = work.fromD.length > n ? work.fromD : (work.fromD = new Uint16Array(n + 1));
  cost.fill(Infinity, 0, n + 1);
  cost[0] = 0;
  let prevLong = false;
  for (let k = 0; k < n; k++) {
    const c0 = cost[k];
    const i = s + k;
    const p0 = start[i], p1 = start[i + 1];
    // Long repeats: when this position and the one before both reach a full 258-byte match, take
    // it and jump (zopfli's shortcut). Flat backgrounds otherwise cost 258 relaxations per byte.
    const longest = p1 > p0 ? pairs[p1 - 1] >>> 16 : 0;
    if (JUMP && longest === 258 && prevLong && n - k > 258 && c0 < Infinity) {
      const d = pairs[p1 - 1] & 0xffff;
      const c = c0 + dist[DIST_SYM[d]] + len[258];
      if (c < cost[k + 258]) { cost[k + 258] = c; fromL[k + 258] = 258; fromD[k + 258] = d; }
      k += 257;
      continue;
    }
    prevLong = longest === 258;
    const cl = c0 + lit[data[i]];
    if (cl < cost[k + 1]) { cost[k + 1] = cl; fromL[k + 1] = 1; fromD[k + 1] = 0; }
    if (p0 === p1) continue;
    const room = n - k;
    let lo = 3;
    for (let p = p0; p < p1; p++) {
      const pr = pairs[p];
      let hi = pr >>> 16;
      const d = pr & 0xffff;
      if (hi > room) hi = room;
      if (hi >= lo) {
        const base = c0 + dist[DIST_SYM[d]];
        // Every length up to DENSE; above it only the last length of each length code and the
        // pair's own maximum (within one code the price is the same, so the longest is the
        // natural pick). Cuts the work in flat areas from 258 relaxations per byte to ~30.
        const dense = hi < DENSE ? hi : DENSE;
        for (let l = lo; l <= dense; l++) {
          const c = base + len[l];
          if (c < cost[k + l]) { cost[k + l] = c; fromL[k + l] = l; fromD[k + l] = d; }
        }
        if (hi > DENSE) {
          let l = lo > DENSE ? lo : DENSE + 1;
          for (l = NEXT_END[l]; l < hi; l = NEXT_END[l + 1]) {
            const c = base + len[l];
            if (c < cost[k + l]) { cost[k + l] = c; fromL[k + l] = l; fromD[k + l] = d; }
          }
          const c = base + len[hi];
          if (c < cost[k + hi]) { cost[k + hi] = c; fromL[k + hi] = hi; fromD[k + hi] = d; }
        }
      }
      lo = hi + 1;
      if (lo > room) break;
    }
  }
  // Trace back.
  let count = 0;
  for (let k = n; k > 0; k -= fromL[k]) count++;
  const outL = new Uint16Array(count), outD = new Uint16Array(count);
  let j = count;
  for (let k = n; k > 0; ) {
    const l = fromL[k];
    j--;
    if (fromD[k] === 0) { outL[j] = data[s + k - 1]; outD[j] = 0; }
    else { outL[j] = l; outD[j] = fromD[k]; }
    k -= l;
  }
  return { lit: outL, dst: outD, count, bits: cost[n] };
}

/** Symbol histograms of an LZ77 stream slice [a, b). */
export function stats(store, a = 0, b = store.count, ll = new Uint32Array(286), dd = new Uint32Array(30)) {
  ll.fill(0); dd.fill(0);
  const { lit, dst } = store;
  for (let i = a; i < b; i++) {
    if (dst[i] === 0) ll[lit[i]]++;
    else { ll[257 + LEN_SYM[lit[i]]]++; dd[DIST_SYM[dst[i]]]++; }
  }
  ll[256] = 1;
  return { ll, dd };
}
