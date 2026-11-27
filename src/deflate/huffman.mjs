// Length-limited Huffman code lengths by package-merge (optimal for the limit), and canonical codes.

/**
 * Code lengths for `freqs` (counts), no length above `limit`. Symbols with count 0 get length 0.
 * A single used symbol gets length 1. Fast path: plain Huffman by the two-queue method on sorted
 * weights; only when that exceeds the limit, package-merge.
 */
const SYMS = new Int32Array(320), PW = new Float64Array(640), PAR = new Int32Array(640), DEP = new Int32Array(640);
export function codeLengths(freqs, limit, out = new Uint8Array(freqs.length)) {
  out.fill(0);
  let m = 0;
  for (let i = 0; i < freqs.length; i++) if (freqs[i] > 0) SYMS[m++] = i;
  if (m === 0) return out;
  if (m <= 2) { for (let i = 0; i < m; i++) out[SYMS[i]] = 1; return out; }
  const syms = Array.from(SYMS.subarray(0, m)).sort((a, b) => freqs[a] - freqs[b] || a - b);
  // Two queues: leaves 0..m-1 (sorted), internal nodes m.. in creation order (also sorted).
  for (let i = 0; i < m; i++) PW[i] = freqs[syms[i]];
  let a = 0, b = m, next = m;
  const pick = () => (a < m && (b >= next || PW[a] <= PW[b]) ? a++ : b++);
  while (next < 2 * m - 1) {
    const x = pick(), y = pick();
    PW[next] = PW[x] + PW[y];
    PAR[x] = next; PAR[y] = next;
    next++;
  }
  const root = 2 * m - 2;
  DEP[root] = 0;
  let maxDepth = 0;
  for (let k = root - 1; k >= 0; k--) { DEP[k] = DEP[PAR[k]] + 1; }
  for (let i = 0; i < m; i++) { const d = DEP[i]; if (d > maxDepth) maxDepth = d; }
  if (maxDepth <= limit) {
    for (let i = 0; i < m; i++) out[syms[i]] = DEP[i];
    return out;
  }
  return packageMerge(freqs, limit, out, syms);
}

function packageMerge(freqs, limit, out, syms) {
  const m = syms.length;
  // Node pool: leaves 0..m-1, packages after. kind: leaf index >= 0, or -1 for a package (left,right).
  const cap = m + limit * 2 * m;
  const w = new Float64Array(cap);
  const L = new Int32Array(cap);
  const R = new Int32Array(cap);
  const leaf = new Int32Array(cap).fill(-1);
  let nodes = 0;
  for (let i = 0; i < m; i++) { w[nodes] = freqs[syms[i]]; leaf[nodes] = i; nodes++; }
  let prev = new Int32Array(m);
  for (let i = 0; i < m; i++) prev[i] = i;
  let prevLen = m;
  for (let level = 1; level < limit; level++) {
    // Package pairs of prev, merge with the leaves.
    const packs = Math.floor(prevLen / 2);
    const cur = new Int32Array(m + packs);
    let a = 0, b = 0, k = 0;
    const packIds = new Int32Array(packs);
    for (let p = 0; p < packs; p++) {
      const x = prev[2 * p], y = prev[2 * p + 1];
      w[nodes] = w[x] + w[y]; L[nodes] = x; R[nodes] = y; packIds[p] = nodes; nodes++;
    }
    while (a < m || b < packs) {
      if (b >= packs || (a < m && w[a] <= w[packIds[b]])) cur[k++] = a++;
      else cur[k++] = packIds[b++];
    }
    prev = cur;
    prevLen = k;
  }
  const take = 2 * m - 2;
  const count = new Int32Array(m);
  const stack = [];
  for (let i = 0; i < take && i < prevLen; i++) {
    stack.push(prev[i]);
    while (stack.length) {
      const n = stack.pop();
      if (leaf[n] >= 0) count[leaf[n]]++;
      else { stack.push(L[n]); stack.push(R[n]); }
    }
  }
  for (let i = 0; i < m; i++) out[syms[i]] = count[i];
  return out;
}

/** Canonical codes (bit-reversed, ready for LSB-first writing) for code lengths. */
export function canonicalCodes(lengths) {
  const maxBits = 16;
  const blCount = new Uint16Array(maxBits);
  for (let i = 0; i < lengths.length; i++) blCount[lengths[i]]++;
  blCount[0] = 0;
  const next = new Uint16Array(maxBits);
  let code = 0;
  for (let b = 1; b < maxBits; b++) { code = (code + blCount[b - 1]) << 1; next[b] = code; }
  const codes = new Uint16Array(lengths.length);
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i];
    if (len === 0) continue;
    let c = next[len]++;
    let r = 0;
    for (let k = 0; k < len; k++) { r = (r << 1) | (c & 1); c >>= 1; }
    codes[i] = r;
  }
  return codes;
}
