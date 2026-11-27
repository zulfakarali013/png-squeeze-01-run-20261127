// DEFLATE tables (RFC 1951): length and distance codes, their extra bits, and fast lookups.

export const LEN_BASE = Uint16Array.of(3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258);
export const LEN_EXTRA = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0);
export const DIST_BASE = Uint16Array.of(1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577);
export const DIST_EXTRA = Uint8Array.of(0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13);

/** LEN_SYM[len] = length code index 0..28 (symbol 257 + it), for len 3..258. */
export const LEN_SYM = new Uint8Array(259);
for (let c = 0; c < 29; c++) {
  const hi = c === 28 ? 258 : LEN_BASE[c] + (1 << LEN_EXTRA[c]) - 1;
  for (let l = LEN_BASE[c]; l <= Math.min(hi, 258); l++) LEN_SYM[l] = c;
}
LEN_SYM[258] = 28;

/** DIST_SYM[d] = distance code 0..29 for d 1..32768. */
export const DIST_SYM = new Uint8Array(32769);
for (let c = 0; c < 30; c++) {
  const hi = DIST_BASE[c] + (1 << DIST_EXTRA[c]) - 1;
  for (let d = DIST_BASE[c]; d <= Math.min(hi, 32768); d++) DIST_SYM[d] = c;
}

/** Order the code-length code lengths are written in. */
export const CL_ORDER = Uint8Array.of(16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15);
