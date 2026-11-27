// Local scorer: runs the checker's points() on every practice instance and prints points and the score.
// usage: node tools/score.mjs <kit-dir> <output-dir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [kit, out] = process.argv.slice(2);
const { points } = await import(join(kit, 'program/scorer/checker/check.mjs'));
const manifest = JSON.parse(readFileSync(join(kit, 'practice/reference/manifest.json'), 'utf8'));
let sum = 0;
for (const inst of manifest.instances) {
  const files = { 'image.png': new Uint8Array(readFileSync(join(kit, 'practice/reference', inst.id, 'image.png'))) };
  let outputs;
  try { outputs = { 'image.png': new Uint8Array(readFileSync(join(out, inst.id, 'image.png'))) }; } catch { outputs = { 'image.png': new Uint8Array(0) }; }
  const r = points(files, inst.key, outputs);
  sum += r.points;
  console.log(inst.id, inst.key.theme.padEnd(5), Math.round(r.points * 1000), r.detail);
}
console.log('score', Math.round((1000 * sum) / manifest.instances.length));
