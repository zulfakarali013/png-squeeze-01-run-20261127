// The screen: for every form and filter strategy, weigh the filtered data with zlib (fast, C) and
// keep the candidates ranked by size. The best go on to the optimal deflate. Everything here is a
// fixed amount of work (no clock), so two runs give the same bytes. Plans per form: fixed 0/2/4 and
// entropy (palette: 0 and entropy) — filters 1 and 3 and minsum never won the screen on practice.
import { deflateSync, constants } from 'node:zlib';
import { formsOf } from './forms.mjs';
import { allFiltered, assemble, heuristicTypes, bandTypes, refineTypes } from './filters.mjs';
import { extraBytes } from './pngio.mjs';

const SCREEN = { level: 6, memLevel: 9, strategy: constants.Z_DEFAULT_STRATEGY };

export function zlibOf(raw, opts = SCREEN) {
  const z = deflateSync(raw, opts);
  return new Uint8Array(z.buffer, z.byteOffset, z.length);
}

function candidate(form, label, trials, types, height, stride) {
  const raw = assemble(trials, types, height, stride);
  const zlib = zlibOf(raw);
  return { form, label, types, raw, zlib, bytes: zlib.length + extraBytes(form) };
}

/** Candidates [{form, label, types, raw, zlib, bytes}] sorted smallest first. */
export function screen(rgba, width, height, { bands = [[8, 8]] } = {}) {
  const out = [];
  const perForm = [];
  for (const form of formsOf(rgba)) {
    const stride = width * form.bpp;
    const trials = allFiltered(form.samples, width, height, form.bpp);
    // A palette is screened unfiltered and by entropy; channel forms by every fixed filter too.
    const plans = form.colourType === 3 ? [0, 'entropy'] : [0, 2, 4, 'entropy'];
    let bestHere = Infinity;
    for (const p of plans) {
      const types = typeof p === 'number' ? new Uint8Array(height).fill(p) : heuristicTypes(trials, height, stride, p);
      const c = candidate(form, typeof p === 'number' ? `f${p}` : p, trials, types, height, stride);
      out.push(c);
      if (c.bytes < bestHere) bestHere = c.bytes;
    }
    perForm.push({ form, trials, stride, bestHere });
  }
  // Band search (the costly strategy) only on the form that screened best.
  perForm.sort((a, b) => a.bestHere - b.bestHere);
  const top = perForm[0];
  for (const [band, look] of bands) {
    let types = bandTypes(top.trials, height, top.stride, { band, look });
    types = refineTypes(top.trials, types, height, top.stride, { band: 4, look: 8 });
    out.push(candidate(top.form, `band${band}+${look}`, top.trials, types, height, top.stride));
  }
  out.sort((a, b) => a.bytes - b.bytes);
  // Level 6 ranks close candidates poorly; re-weigh the leading few at level 9 (closer to what the
  // optimal deflate will find) and rank by that.
  const lead = out.slice(0, 4);
  for (const c of lead) { c.zlib = zlibOf(c.raw, { level: 9, memLevel: 9 }); c.bytes = c.zlib.length + extraBytes(c.form); }
  lead.sort((a, b) => a.bytes - b.bytes);
  return lead.concat(out.slice(4));
}
