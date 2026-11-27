// Our optimal deflate (zopfli-style): find matches once, iterate the shortest-path parse under a cost
// model learned from the previous parse, split into blocks, re-tune each block's parse with its own
// statistics, split again and write. Wrapped as a zlib stream (RFC 1950). Split points: 32 for the
// first cut, 48 for the final one — more points cost O(n^2) time for well under 1% of bytes.
import { findMatches } from './matcher.mjs';
import { optimalParse, modelFromStats, fixedModel, stats } from './parse.mjs';
import { blockCost, BitWriter, writeBlock } from './blocks.mjs';
import { splitBlocks } from './split.mjs';

function adler32(d) {
  let a = 1, b = 0;
  for (let i = 0; i < d.length; ) {
    const end = Math.min(d.length, i + 5552);
    for (; i < end; i++) { a += d[i]; b += a; }
    a %= 65521; b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function concat(stores) {
  let n = 0;
  for (const s of stores) n += s.count;
  const lit = new Uint16Array(n), dst = new Uint16Array(n);
  let at = 0;
  for (const s of stores) { lit.set(s.lit, at); dst.set(s.dst, at); at += s.count; }
  return { lit, dst, count: n };
}

/** Iterate the parse of data[s, e) from `model` `iters` times; keep the smallest single-block cost. */
function tune(data, matches, s, e, model, iters, work, deadline) {
  let best = null, bestBits = Infinity;
  let m = model;
  for (let it = 0; it < iters; it++) {
    const store = optimalParse(data, matches, s, e, m, work);
    const { ll, dd } = stats(store);
    const bits = blockCost(ll, dd);
    if (bits < bestBits) { bestBits = bits; best = store; }
    m = modelFromStats(ll, dd);
    if (Date.now() > deadline) break;
  }
  return { store: best, bits: bestBits };
}

export function deflateOptimal(data, { deadline = Infinity, cut = 1024, nice = 1000, iters = 4, blockIters = 1 } = {}) {
  const t0 = Date.now();
  const total = deadline - t0;
  const matches = findMatches(data, { cut, nice, deadline: t0 + total * 0.6 });
  const work = { cost: new Float64Array(0), fromL: new Uint16Array(0), fromD: new Uint16Array(0) };
  const g = tune(data, matches, 0, data.length, fixedModel(), iters, work, t0 + total * 0.8);
  // First split on the global parse, then tune each block on its own statistics.
  const { bounds } = splitBlocks(g.store, { points: 32, deadline: t0 + total * 0.85 });
  const stores = [];
  let pos = 0, sym = 0;
  for (let k = 1; k < bounds.length; k++) {
    let bytes = 0;
    for (; sym < bounds[k]; sym++) bytes += g.store.dst[sym] === 0 ? 1 : g.store.lit[sym];
    const s = pos, e = pos + bytes;
    pos = e;
    const seg = sliceStore(g.store, bounds[k - 1], bounds[k]);
    const segStats = stats(seg);
    let segBest = seg, segBits = blockCost(segStats.ll, segStats.dd);
    if (Date.now() < t0 + total * 0.9) {
      const r = tune(data, matches, s, e, modelFromStats(segStats.ll, segStats.dd), blockIters, work, t0 + total * 0.9);
      if (r.bits < segBits) { segBest = r.store; segBits = r.bits; }
    }
    stores.push(segBest);
  }
  const all = concat(stores);
  const fin = splitBlocks(all, { points: 48, deadline: t0 + total * 0.97 });
  const w = new BitWriter(1 << 20);
  const b = fin.bounds;
  for (let k = 1; k < b.length; k++) {
    const { ll, dd } = stats(all, b[k - 1], b[k]);
    writeBlock(w, all, b[k - 1], b[k], k === b.length - 1, ll, dd);
  }
  const body = w.finish();
  const out = new Uint8Array(body.length + 6);
  out[0] = 0x78; out[1] = 0xda;
  out.set(body, 2);
  const ad = adler32(data);
  out[out.length - 4] = ad >>> 24; out[out.length - 3] = (ad >>> 16) & 255; out[out.length - 2] = (ad >>> 8) & 255; out[out.length - 1] = ad & 255;
  return out;
}

function sliceStore(st, a, b) {
  return { lit: st.lit.subarray(a, b), dst: st.dst.subarray(a, b), count: b - a };
}
