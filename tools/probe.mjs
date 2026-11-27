// Dev probe: screen one practice image, re-encode the best candidate with our optimal deflate,
// verify it inflates back exactly, and print sizes and timings. usage: node tools/probe.mjs i001 [ms]
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { readPng, extraBytes } from '../src/pngio.mjs';
import { screen } from '../src/screen.mjs';
import { deflateOptimal } from '../src/deflate/optimal.mjs';

const id = process.argv[2] ?? 'i001';
const ms = Number(process.argv[3] ?? 6000);
const kit = new URL('../../kit/png-squeeze-01-run-20261127-kit/', import.meta.url).pathname;
const { width, height, rgba } = readPng(new Uint8Array(readFileSync(`${kit}practice/input/${id}/image.png`)));
let t = Date.now();
const cands = screen(rgba, width, height, { brute: process.env.BRUTE === '1' });
console.log('screen ms', Date.now() - t, cands.slice(0, 4).map((c) => `${c.form.name}/${c.label}:${c.bytes}`).join(' '));
const best = cands[0];
if (process.env.DUMP) (await import('node:fs')).writeFileSync(process.env.DUMP, best.raw);
t = Date.now();
const z = deflateOptimal(best.raw, { deadline: Date.now() + ms });
const back = inflateSync(z);
const ok = Buffer.compare(back, Buffer.from(best.raw)) === 0;
console.log('optimal ms', Date.now() - t, 'zlib', best.zlib.length, 'ours', z.length, 'png', z.length + extraBytes(best.form) + 57, ok ? 'OK' : 'MISMATCH');
