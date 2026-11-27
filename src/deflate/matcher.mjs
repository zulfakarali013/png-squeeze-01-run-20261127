// LZ77 match finder for the optimal parser: a binary tree over 4-byte hashes (as LZMA's BT4) plus a
// 3-byte hash for the nearest length-3 match. For every position it records (length, distance)
// pairs of strictly increasing length; the parser takes, for each length L, the first pair reaching
// it. Positions inside a match of at least `nice` bytes are only inserted (skipped), as zopfli does.

const WINDOW = 32768;

export function findMatches(data, { cut = 48, nice = 258, deadline = Infinity } = {}) {
  const n = data.length;
  const H4 = 1 << 18, H3 = 1 << 16;
  const head4 = new Int32Array(H4).fill(-1);
  const head3 = new Int32Array(H3).fill(-1);
  const son = new Int32Array(2 * n);
  const start = new Int32Array(n + 1);
  let cap = Math.max(1 << 16, n);
  let pairs = new Uint32Array(cap);
  let np = 0;
  const push = (l, d) => {
    if (np >= cap) { cap *= 2; const p = new Uint32Array(cap); p.set(pairs); pairs = p; }
    pairs[np++] = (l << 16) | d;
  };

  // Insert position pos into the tree; when `record`, push the matches found. Returns the longest length.
  const walk = (pos, record) => {
    const lenLimit = Math.min(258, n - pos);
    if (lenLimit < 4) return 0;
    const b0 = data[pos], b1 = data[pos + 1], b2 = data[pos + 2], b3 = data[pos + 3];
    const h3 = ((b0 << 8) ^ (b1 << 4) ^ b2 ^ (b1 << 11)) & (H3 - 1);
    const h4 = (((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) * 2654435761) >>> 14;
    let maxLen = 2;
    if (record) {
      const c3 = head3[h3];
      if (c3 >= 0 && pos - c3 <= WINDOW && data[c3] === b0 && data[c3 + 1] === b1 && data[c3 + 2] === b2 && data[c3 + 3] !== b3) {
        push(3, pos - c3);
        maxLen = 3;
      }
    }
    head3[h3] = pos;
    let cur = head4[h4];
    head4[h4] = pos;
    let ptr0 = 2 * pos + 1, ptr1 = 2 * pos;
    let len0 = 0, len1 = 0;
    let budget = cut;
    for (;;) {
      if (cur < 0 || pos - cur > WINDOW || budget-- === 0) { son[ptr0] = -1; son[ptr1] = -1; break; }
      const pair = 2 * cur;
      let len = len0 < len1 ? len0 : len1;
      if (data[cur + len] === data[pos + len]) {
        while (++len < lenLimit && data[cur + len] === data[pos + len]);
        if (len > maxLen) {
          maxLen = len;
          if (record && len >= 3) push(len, pos - cur);
          if (len >= lenLimit) { son[ptr1] = son[pair]; son[ptr0] = son[pair + 1]; break; }
        }
      }
      if (data[cur + len] < data[pos + len]) { son[ptr1] = cur; ptr1 = pair + 1; cur = son[ptr1]; len1 = len; }
      else { son[ptr0] = cur; ptr0 = pair; cur = son[ptr0]; len0 = len; }
    }
    return maxLen;
  };

  let i = 0, steps = 0;
  while (i < n) {
    start[i] = np;
    const best = walk(i, true);
    if (best >= nice) {
      const end = Math.min(n, i + best);
      for (let j = i + 1; j < end; j++) { start[j] = np; walk(j, false); }
      i = end;
    } else i++;
    if ((++steps & 0x3fff) === 0 && Date.now() > deadline) {
      for (let j = i; j < n; j++) start[j] = np;
      i = n;
    }
  }
  start[n] = np;
  return { start, pairs: pairs.subarray(0, np) };
}
