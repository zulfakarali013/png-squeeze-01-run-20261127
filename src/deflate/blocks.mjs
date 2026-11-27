// DEFLATE block coding: Huffman code lengths for a block, the dynamic header (code lengths run-length
// coded with 16/17/18, the cheapest of eight variants), exact block cost in bits, and the bit writer.
import { codeLengths, canonicalCodes } from './huffman.mjs';
import { LEN_SYM, LEN_EXTRA, LEN_BASE, DIST_SYM, DIST_EXTRA, DIST_BASE, CL_ORDER } from './tables.mjs';

const CL_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 3, 7];

/** Run-length code the combined lengths. Returns {syms, extra} arrays. */
function rle(lens, use16, use17, use18) {
  const syms = [], extra = [];
  const n = lens.length;
  for (let i = 0; i < n; ) {
    const v = lens[i];
    let r = 1;
    while (i + r < n && lens[i + r] === v) r++;
    i += r;
    if (v === 0) {
      while (use18 && r >= 11) { const t = Math.min(r, 138); syms.push(18); extra.push(t - 11); r -= t; }
      while (use17 && r >= 3) { const t = Math.min(r, 10); syms.push(17); extra.push(t - 3); r -= t; }
      while (r-- > 0) { syms.push(0); extra.push(0); }
    } else {
      syms.push(v); extra.push(0); r--;
      while (use16 && r >= 3) { const t = Math.min(r, 6); syms.push(16); extra.push(t - 3); r -= t; }
      while (r-- > 0) { syms.push(v); extra.push(0); }
    }
  }
  return { syms, extra };
}

/** The cheapest dynamic header for these code lengths: {bits, hlit, hdist, hclen, clLen, syms, extra}. */
export function header(llLen, dLen) {
  let hlit = 286; while (hlit > 257 && llLen[hlit - 1] === 0) hlit--;
  let hdist = 30; while (hdist > 1 && dLen[hdist - 1] === 0) hdist--;
  const lens = new Uint8Array(hlit + hdist);
  lens.set(llLen.subarray(0, hlit), 0);
  lens.set(dLen.subarray(0, hdist), hlit);
  let best = null;
  const freq = new Uint32Array(19);
  for (let v = 0; v < 8; v++) {
    const { syms, extra } = rle(lens, v & 1, v & 2, v & 4);
    freq.fill(0);
    for (const s of syms) freq[s]++;
    const clLen = codeLengths(freq, 7);
    let hclen = 19; while (hclen > 4 && clLen[CL_ORDER[hclen - 1]] === 0) hclen--;
    let bits = 14 + 3 * hclen;
    for (let s = 0; s < 19; s++) bits += freq[s] * (clLen[s] + CL_EXTRA[s]);
    if (!best || bits < best.bits) best = { bits, hlit, hdist, hclen, clLen, syms, extra };
  }
  return best;
}

/** Bits of the cheapest header, counting only (no arrays kept): used when weighing many blocks. */
const HL = new Uint8Array(316), CF = new Uint32Array(19), CLL = new Uint8Array(19);
export function headerBits(llLen, dLen) {
  let hlit = 286; while (hlit > 257 && llLen[hlit - 1] === 0) hlit--;
  let hdist = 30; while (hdist > 1 && dLen[hdist - 1] === 0) hdist--;
  const n = hlit + hdist;
  for (let i = 0; i < hlit; i++) HL[i] = llLen[i];
  for (let i = 0; i < hdist; i++) HL[hlit + i] = dLen[i];
  let best = Infinity;
  for (let v = 0; v < 8; v++) {
    const u16 = v & 1, u17 = v & 2, u18 = v & 4;
    CF.fill(0);
    let x = 0;
    for (let i = 0; i < n; ) {
      const val = HL[i];
      let r = 1;
      while (i + r < n && HL[i + r] === val) r++;
      i += r;
      if (val === 0) {
        while (u18 && r >= 11) { const t = r < 138 ? r : 138; CF[18]++; x += 7; r -= t; }
        while (u17 && r >= 3) { const t = r < 10 ? r : 10; CF[17]++; x += 3; r -= t; }
        CF[0] += r;
      } else {
        CF[val]++; r--;
        while (u16 && r >= 3) { const t = r < 6 ? r : 6; CF[16]++; x += 2; r -= t; }
        CF[val] += r;
      }
    }
    codeLengths(CF, 7, CLL);
    let hclen = 19; while (hclen > 4 && CLL[CL_ORDER[hclen - 1]] === 0) hclen--;
    let bits = 14 + 3 * hclen + x;
    for (let s = 0; s < 19; s++) bits += CF[s] * CLL[s];
    if (bits < best) best = bits;
  }
  return best;
}

/** Code lengths for a block's histograms (at least one distance code so every decoder is happy). */
export function blockLengths(ll, dd) {
  const llLen = codeLengths(ll, 15);
  let any = false;
  for (let i = 0; i < 30; i++) if (dd[i]) { any = true; break; }
  let dLen;
  if (any) dLen = codeLengths(dd, 15);
  else { dLen = new Uint8Array(30); dLen[0] = 1; }
  return { llLen, dLen };
}

/** Extra bits carried by a block's length and distance symbols. */
function extraBits(ll, dd) {
  let b = 0;
  for (let s = 0; s < 29; s++) b += ll[257 + s] * LEN_EXTRA[s];
  for (let s = 0; s < 30; s++) b += dd[s] * DIST_EXTRA[s];
  return b;
}

const FIXED_LL = new Uint8Array(288);
for (let i = 0; i < 288; i++) FIXED_LL[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
const FIXED_D = new Uint8Array(30).fill(5);

/** Exact bits of a block with these histograms (ll[256] must count the end-of-block): dynamic vs fixed. */
const LLB = new Uint8Array(286), DB = new Uint8Array(30);
export function blockCost(ll, dd) {
  const llLen = codeLengths(ll, 15, LLB);
  let any = false;
  for (let i = 0; i < 30; i++) if (dd[i]) { any = true; break; }
  let dLen;
  if (any) dLen = codeLengths(dd, 15, DB);
  else { DB.fill(0); DB[0] = 1; dLen = DB; }
  let dyn = 3 + headerBits(llLen, dLen), fix = 3;
  for (let i = 0; i < 286; i++) { dyn += ll[i] * llLen[i]; fix += ll[i] * FIXED_LL[i]; }
  for (let i = 0; i < 30; i++) { dyn += dd[i] * dLen[i]; fix += dd[i] * 5; }
  const x = extraBits(ll, dd);
  return Math.min(dyn, fix) + x;
}

/** LSB-first bit writer. */
export class BitWriter {
  constructor(cap = 1 << 16) { this.buf = new Uint8Array(cap); this.pos = 0; this.acc = 0; this.n = 0; }
  bits(v, n) {
    this.acc |= v << this.n;
    this.n += n;
    while (this.n >= 8) {
      if (this.pos >= this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
      this.buf[this.pos++] = this.acc & 0xff;
      this.acc >>>= 8;
      this.n -= 8;
    }
  }
  finish() { if (this.n > 0) this.bits(0, 8 - this.n); return this.buf.subarray(0, this.pos); }
}

/** Writes store[a, b) as one block (dynamic or fixed, whichever is smaller). */
export function writeBlock(w, store, a, b, final, ll, dd) {
  const { llLen: dynLL, dLen: dynD } = blockLengths(ll, dd);
  const h = header(dynLL, dynD);
  let dyn = h.bits, fix = 0;
  for (let i = 0; i < 286; i++) { dyn += ll[i] * dynLL[i]; fix += ll[i] * FIXED_LL[i]; }
  for (let i = 0; i < 30; i++) { dyn += dd[i] * dynD[i]; fix += dd[i] * 5; }
  const fixed = fix <= dyn;
  const llLen = fixed ? FIXED_LL : dynLL, dLen = fixed ? FIXED_D : dynD;
  w.bits(final ? 1 : 0, 1);
  w.bits(fixed ? 1 : 2, 2);
  if (!fixed) {
    w.bits(h.hlit - 257, 5); w.bits(h.hdist - 1, 5); w.bits(h.hclen - 4, 4);
    for (let i = 0; i < h.hclen; i++) w.bits(h.clLen[CL_ORDER[i]], 3);
    const clCodes = canonicalCodes(h.clLen);
    for (let i = 0; i < h.syms.length; i++) {
      const s = h.syms[i];
      w.bits(clCodes[s], h.clLen[s]);
      if (s >= 16) w.bits(h.extra[i], CL_EXTRA[s]);
    }
  }
  const llCodes = canonicalCodes(llLen), dCodes = canonicalCodes(dLen);
  const { lit, dst } = store;
  for (let i = a; i < b; i++) {
    const d = dst[i];
    if (d === 0) { const c = lit[i]; w.bits(llCodes[c], llLen[c]); continue; }
    const l = lit[i], ls = LEN_SYM[l];
    w.bits(llCodes[257 + ls], llLen[257 + ls]);
    if (LEN_EXTRA[ls]) w.bits(l - LEN_BASE[ls], LEN_EXTRA[ls]);
    const ds = DIST_SYM[d];
    w.bits(dCodes[ds], dLen[ds]);
    if (DIST_EXTRA[ds]) w.bits(d - DIST_BASE[ds], DIST_EXTRA[ds]);
  }
  w.bits(llCodes[256], llLen[256]);
}
