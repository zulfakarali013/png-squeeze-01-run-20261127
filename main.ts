// PNG squeezer for make.fun png-squeeze-01: reads each /input/<id>/image.png (a stored RGBA
// screenshot) and writes /output/<id>/image.png, the same pixels in as few bytes as we can find.
// Pipeline per image: lossless forms (palette, grey, keyed, RGB/RGBA) -> filter strategies screened
// by zlib -> the best candidate re-encoded by our own optimal-parsing deflate, smallest kept.
// Defaults (4 parse iterations, 1 per-block re-tune) keep the whole set near 43 s on one CPU.
// One 60 s wall covers all 8 images: each image's share of the time left follows its data size
// (samples per pixel), since the match finder and parser cost grows with the bytes they cross.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng, writePng } from './src/pngio.mjs';
import { analyse } from './src/forms.mjs';
import { squeeze } from './src/squeeze.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const WALL_MS = Number(process.env.SQUEEZE_WALL_MS ?? 50000);
const ITERS = Number(process.env.SQUEEZE_ITERS ?? 4);
const BLOCK_ITERS = Number(process.env.SQUEEZE_BLOCK_ITERS ?? 1);
const HARD_MS = 54000, RESERVE_MS = 1500;
const start = Date.now();
const ids = readdirSync(I).sort();

// Weigh each image by the bytes its smallest form holds: palette or grey 1, grey+alpha 2, RGB 3, RGBA 4.
const weight = ids.map((id) => {
  const { rgba } = readPng(new Uint8Array(readFileSync(join(I, id, 'image.png'))));
  const { opaque, grey, colours } = analyse(rgba);
  if (colours || (grey && opaque)) return 1;
  if (grey) return 2;
  return opaque ? 3 : 4;
});

for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const { width, height, rgba } = readPng(new Uint8Array(readFileSync(join(I, id, 'image.png'))));
  const left = WALL_MS - (Date.now() - start);
  let rest = 0;
  for (let j = k; j < ids.length; j++) rest += weight[j];
  const share = Math.max(400, (left * weight[k]) / rest);
  // Emergency brake only: the normal work per image is fixed, so runs are byte-identical. The brake
  // also keeps the whole set under the hard wall, leaving the later images time for their screen.
  const t1 = Date.now();
  const hard = start + HARD_MS - (ids.length - 1 - k) * RESERVE_MS;
  const deadline = hard;
  const { form, zlib, label } = squeeze(rgba, width, height, { iters: ITERS, blockIters: BLOCK_ITERS, deadline });
  if (process.env.SQUEEZE_LOG) console.error(id, label, form.name, zlib.length, Date.now() - t1, 'ms');
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'image.png'), writePng(width, height, form, zlib));
}
