// Block splitting: cut the LZ77 stream into blocks where a new Huffman code pays for its header.
// Checkpoints every `step` symbols carry cumulative histograms; a DP over checkpoints picks the
// partition with the fewest total bits (each block's exact cost by blockCost).
import { LEN_SYM, DIST_SYM } from './tables.mjs';
import { blockCost } from './blocks.mjs';

export function splitBlocks(store, { points = 120, maxSpan = Infinity, deadline = Infinity } = {}) {
  const n = store.count;
  const C = Math.max(1, Math.min(points, Math.ceil(n / 64)));
  const cuts = [];
  for (let c = 0; c <= C; c++) cuts.push(Math.round((c * n) / C));
  // Cumulative histograms at each cut.
  const cumL = new Uint32Array((C + 1) * 286), cumD = new Uint32Array((C + 1) * 30);
  const { lit, dst } = store;
  const ll = new Uint32Array(286), dd = new Uint32Array(30);
  let i = 0;
  for (let c = 1; c <= C; c++) {
    for (; i < cuts[c]; i++) {
      if (dst[i] === 0) ll[lit[i]]++;
      else { ll[257 + LEN_SYM[lit[i]]]++; dd[DIST_SYM[dst[i]]]++; }
    }
    cumL.set(ll, c * 286); cumD.set(dd, c * 30);
  }
  const hl = new Uint32Array(286), hd = new Uint32Array(30);
  const cost = (a, b) => {
    for (let s = 0; s < 286; s++) hl[s] = cumL[b * 286 + s] - cumL[a * 286 + s];
    for (let s = 0; s < 30; s++) hd[s] = cumD[b * 30 + s] - cumD[a * 30 + s];
    hl[256] = 1;
    return blockCost(hl, hd);
  };
  const best = new Float64Array(C + 1).fill(Infinity);
  const from = new Int32Array(C + 1);
  best[0] = 0;
  for (let b = 1; b <= C; b++) {
    const lo = Math.max(0, b - maxSpan);
    // Past the deadline only extend the previous block or start one at b-1.
    const late = Date.now() > deadline;
    for (let a = late ? Math.max(lo, b - 1) : lo; a < b; a++) {
      const c = best[a] + cost(a, b);
      if (c < best[b]) { best[b] = c; from[b] = a; }
    }
    if (late && from[b] === b - 1 && b > 1) {
      const c = best[from[b - 1]] + cost(from[b - 1], b);
      if (c < best[b]) { best[b] = c; from[b] = from[b - 1]; }
    }
  }
  const bounds = [];
  for (let b = C; b > 0; b = from[b]) bounds.push(cuts[b]);
  bounds.push(0);
  bounds.reverse();
  return { bounds, bits: best[C] };
}
