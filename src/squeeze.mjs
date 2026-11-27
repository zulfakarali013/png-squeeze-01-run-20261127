// One image end to end: screen forms and filters with zlib, then re-encode the best candidate with
// our optimal deflate and keep whichever stream is smaller. Work is fixed by `effort` (iteration
// counts), not by the clock, so output is deterministic; `deadline` is only an emergency brake.
import { screen } from './screen.mjs';
import { deflateOptimal } from './deflate/optimal.mjs';
import { extraBytes } from './pngio.mjs';

export function squeeze(rgba, width, height, { iters = 10, blockIters = 3, deadline = Infinity } = {}) {
  const cands = screen(rgba, width, height);
  const best = cands[0];
  let zlib = best.zlib, bytes = best.bytes;
  const ours = deflateOptimal(best.raw, { iters, blockIters, deadline });
  if (ours.length + extraBytes(best.form) < bytes) { zlib = ours; bytes = ours.length + extraBytes(best.form); }
  return { form: best.form, zlib, label: best.label, bytes };
}
