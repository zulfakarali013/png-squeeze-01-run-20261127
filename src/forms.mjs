// The lossless forms a screenshot can be written in: palette (several entry orders), grey, grey+alpha,
// RGB, RGBA, and grey/RGB with a single tRNS colour key. Every form decodes back to the exact RGBA,
// a fully transparent pixel's colour included.

function words(rgba) {
  const at = rgba.byteOffset % 4 === 0 ? rgba : rgba.slice();
  return new Uint32Array(at.buffer, at.byteOffset, at.length >>> 2);
}

export function analyse(rgba) {
  const n = rgba.length >>> 2;
  const u32 = words(rgba);
  let opaque = true, grey = true;
  const counts = new Map();
  const first = new Map();
  let many = false;
  for (let i = 0, d = 0; i < n; i++, d += 4) {
    if (rgba[d + 3] !== 255) opaque = false;
    if (rgba[d] !== rgba[d + 1] || rgba[d] !== rgba[d + 2]) grey = false;
    if (!many) {
      const c = u32[i];
      const k = counts.get(c);
      if (k === undefined) {
        if (counts.size === 256) many = true;
        else { counts.set(c, 1); first.set(c, i); }
      } else counts.set(c, k + 1);
    }
  }
  const colours = many ? null : [...counts.keys()].map((c) => {
    const b = new Uint8Array(Uint32Array.of(c).buffer);
    return { rgba: [b[0], b[1], b[2], b[3]], word: c, count: counts.get(c), first: first.get(c) };
  });
  return { opaque, grey, colours, u32 };
}

const lum = (c) => 299 * c.rgba[0] + 587 * c.rgba[1] + 114 * c.rgba[2];

/** Palette entries ordered by `order`, the transparent ones first so tRNS stays short. */
function ordered(colours, order) {
  return [...colours].sort((x, y) => {
    const ta = x.rgba[3] === 255 ? 1 : 0, tb = y.rgba[3] === 255 ? 1 : 0;
    if (ta !== tb) return ta - tb;
    if (order === 'luminance') return lum(x) - lum(y) || x.word - y.word;
    if (order === 'first') return x.first - y.first;
    return y.count - x.count || x.word - y.word;
  });
}

function paletteForm(u32, colours, order) {
  const entries = ordered(colours, order);
  const index = new Map(entries.map((c, i) => [c.word, i]));
  const plte = new Uint8Array(entries.length * 3);
  let last = 0;
  entries.forEach((c, i) => {
    plte.set(c.rgba.slice(0, 3), i * 3);
    if (c.rgba[3] !== 255) last = i + 1;
  });
  const trns = last === 0 ? null : Uint8Array.from(entries.slice(0, last), (c) => c.rgba[3]);
  const samples = new Uint8Array(u32.length);
  for (let i = 0; i < u32.length; i++) samples[i] = index.get(u32[i]);
  return { name: `palette-${order}`, colourType: 3, bpp: 1, samples, plte, trns };
}

/** The single fully transparent value that can be keyed by tRNS, or null. */
function colourKey(rgba, grey) {
  let key = -1;
  for (let d = 0; d < rgba.length; d += 4) {
    const a = rgba[d + 3];
    if (a === 255) continue;
    if (a !== 0) return null;
    const v = grey ? rgba[d] : (rgba[d] << 16) | (rgba[d + 1] << 8) | rgba[d + 2];
    if (key === -1) key = v; else if (key !== v) return null;
  }
  if (key === -1) return null;
  for (let d = 0; d < rgba.length; d += 4) {
    if (rgba[d + 3] !== 255) continue;
    const v = grey ? rgba[d] : (rgba[d] << 16) | (rgba[d + 1] << 8) | rgba[d + 2];
    if (v === key) return null;
  }
  return key;
}

function channels(rgba, ct) {
  if (ct === 6) return rgba;
  const n = rgba.length >>> 2;
  const ch = ct === 0 ? 1 : ct === 4 ? 2 : 3;
  const out = new Uint8Array(n * ch);
  for (let i = 0, d = 0, s = 0; i < n; i++, d += 4, s += ch) {
    out[s] = rgba[d];
    if (ct === 4) out[s + 1] = rgba[d + 3];
    else if (ct === 2) { out[s + 1] = rgba[d + 1]; out[s + 2] = rgba[d + 2]; }
  }
  return out;
}

/** Every form worth screening for this image. */
export function formsOf(rgba) {
  const { opaque, grey, colours, u32 } = analyse(rgba);
  const forms = [];
  if (colours) for (const o of ['first', 'count', 'luminance']) forms.push(paletteForm(u32, colours, o));
  if (colours && !grey) return forms;
  const key = opaque ? null : colourKey(rgba, grey);
  let ct, trns = null;
  if (grey) {
    ct = opaque || key !== null ? 0 : 4;
    if (key !== null) trns = Uint8Array.of(0, key);
  } else {
    ct = opaque || key !== null ? 2 : 6;
    if (key !== null) trns = Uint8Array.of(0, key >>> 16, 0, (key >>> 8) & 255, 0, key & 255);
  }
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[ct];
  forms.push({ name: `ct${ct}`, colourType: ct, bpp, samples: channels(rgba, ct), plte: null, trns });
  return forms;
}
