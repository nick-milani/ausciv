// The 90s FMV look for cutscenes (spec "Cutscenes"), as pure functions over RGBA pixel arrays so they run (and are
// tested) without a DOM: a 320×200 frame snapped to 256 colours (each real still gets its own adaptive palette by
// median cut, with video colour bleed; the code-drawn placeholders use a fixed 3-3-2 palette) with an ordered dither, a
// little flicker, VHS tracking glitches for the cuts between shots, and TV static for the ending. The player
// (cutscene.js) draws each still into a 320×200 canvas and runs these over its pixels; scan lines and the screen
// curve are CSS on top.

export const FRAME_W = 320, FRAME_H = 200;

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The 256 colours of a 3-3-2 palette (r, g: 8 levels, b: 4 levels), as [r, g, b] triples. */
export const PALETTE = (() => {
  const out = [];
  for (let r = 0; r < 8; r++) for (let g = 0; g < 8; g++) for (let b = 0; b < 4; b++) out.push([Math.round((r * 255) / 7), Math.round((g * 255) / 7), Math.round((b * 255) / 3)]);
  return out;
})();
const LEVELS8 = PALETTE.filter((_, i) => i % 32 === 0).map((c) => c[0]);
const LEVELS4 = [0, 85, 170, 255];

/** A small deterministic hash → [0, 1). */
export function hash01(i, s = 0) {
  let h = Math.imul(i + 1, 2654435761) ^ Math.imul(s + 101, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Snap every pixel to the 3-3-2 palette with a 4×4 ordered dither; `gain` brightens or dims first (flicker). */
export function dither332(data, w, h, { gain = 1, spread = 1 } = {}) {
  const sR = (255 / 7) * spread, sB = (255 / 3) * spread;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const t = BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.5;
      const r = Math.min(255, Math.max(0, data[i] * gain + t * sR));
      const g = Math.min(255, Math.max(0, data[i + 1] * gain + t * sR));
      const b = Math.min(255, Math.max(0, data[i + 2] * gain + t * sB));
      data[i] = LEVELS8[Math.round((r * 7) / 255)];
      data[i + 1] = LEVELS8[Math.round((g * 7) / 255)];
      data[i + 2] = LEVELS4[Math.round((b * 3) / 255)];
      data[i + 3] = 255;
    }
  }
  return data;
}

/** Box-filter a w×h RGBA image down to tw×th (the Node path; the browser lets drawImage do it). */
export function downsample(src, w, h, tw = FRAME_W, th = FRAME_H) {
  const out = new Uint8ClampedArray(tw * th * 4);
  const kx = w / tw, ky = h / th;
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor(x * kx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * kx));
      const y0 = Math.floor(y * ky), y1 = Math.max(y0 + 1, Math.floor((y + 1) * ky));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * w + xx) * 4;
        r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
      }
      const o = (y * tw + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return out;
}

/** A VHS tracking glitch of strength 0..1: torn bands shifted sideways, a bright tracking line, colour bleed, snow. */
export function glitch(data, w, h, amount, seed = 0) {
  if (amount <= 0) return data;
  const row = new Uint8ClampedArray(w * 4);
  const bands = 2 + Math.floor(amount * 6);
  for (let k = 0; k < bands; k++) {
    const y0 = Math.floor(hash01(k, seed) * h), bh = 2 + Math.floor(hash01(k, seed + 1) * 18 * amount);
    const shift = Math.round((hash01(k, seed + 2) - 0.5) * 60 * amount);
    for (let y = y0; y < Math.min(h, y0 + bh); y++) {
      row.set(data.subarray(y * w * 4, (y + 1) * w * 4));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(w - 1, Math.max(0, x - shift));
        const i = (y * w + x) * 4, j = sx * 4;
        data[i] = row[j]; data[i + 1] = row[Math.min(w * 4 - 3, j + 4 + 1)]; data[i + 2] = row[j + 2];
      }
    }
  }
  const ty = Math.floor(hash01(99, seed) * h);
  for (let y = ty; y < Math.min(h, ty + 2); y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 230;
  }
  snow(data, w, h, amount * 0.25, seed);
  return data;
}

/** Sprinkle `fraction` of the pixels with white/grey snow. */
export function snow(data, w, h, fraction, seed = 0) {
  const n = Math.floor(w * h * fraction);
  for (let k = 0; k < n; k++) {
    const p = Math.floor(hash01(k, seed + 7) * w * h) * 4;
    const v = 80 + Math.floor(hash01(k, seed + 8) * 175);
    data[p] = data[p + 1] = data[p + 2] = v;
  }
  return data;
}

/** Full-screen TV static (the end of the world, and the cuts into the ending). */
export function staticNoise(data, w, h, seed = 0) {
  for (let i = 0, k = 0; i < data.length; i += 4, k++) {
    const v = Math.floor(hash01(k, seed) * 255);
    data[i] = data[i + 1] = data[i + 2] = v;
    data[i + 3] = 255;
  }
  return data;
}

// --- the FMV path, for photo stills: an adaptive palette per image, like the 256-colour video of the day ----------

/** Median cut: the n colours that best cover an RGBA image (sampled every `stride` pixels). → [[r, g, b], ...] */
export function medianCut(data, n = 256, stride = 3) {
  const px = [];
  for (let i = 0; i < data.length; i += 4 * stride) px.push([data[i], data[i + 1], data[i + 2]]);
  let boxes = [px];
  while (boxes.length < n) {
    // Split the box with the widest channel range (ties: the bigger box).
    let bi = -1, best = -1, ch = 0;
    boxes.forEach((b, k) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = 255, hi = 0;
        for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
        const r = (hi - lo) * Math.log2(b.length + 1);
        if (r > best) { best = r; bi = k; ch = c; }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((p, q) => p[ch] - q[ch]);
    const mid = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.filter((b) => b.length).map((b) => {
    const s = [0, 0, 0];
    for (const p of b) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
    return s.map((v) => Math.round(v / b.length));
  });
}

/** A 32×32×32 lookup from 5-bit RGB to the nearest palette entry (index). */
export function paletteLut(palette) {
  const lut = new Uint8Array(32768);
  for (let r = 0; r < 32; r++) for (let g = 0; g < 32; g++) for (let b = 0; b < 32; b++) {
    const R = r * 8 + 4, G = g * 8 + 4, B = b * 8 + 4;
    let bi = 0, bd = Infinity;
    for (let k = 0; k < palette.length; k++) {
      const p = palette[k], d = (p[0] - R) ** 2 * 0.3 + (p[1] - G) ** 2 * 0.59 + (p[2] - B) ** 2 * 0.11;
      if (d < bd) { bd = d; bi = k; }
    }
    lut[(r << 10) | (g << 5) | b] = bi;
  }
  return lut;
}

/** Snap to an adaptive palette with a light ordered dither (the image keeps its tones; the banding reads as 1995). */
export function ditherPalette(data, w, h, palette, lut, { gain = 1, spread = 10 } = {}) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const t = (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * spread;
      const r = Math.min(255, Math.max(0, data[i] * gain + t)) >> 3;
      const g = Math.min(255, Math.max(0, data[i + 1] * gain + t)) >> 3;
      const b = Math.min(255, Math.max(0, data[i + 2] * gain + t)) >> 3;
      const p = palette[lut[(r << 10) | (g << 5) | b]];
      data[i] = p[0]; data[i + 1] = p[1]; data[i + 2] = p[2]; data[i + 3] = 255;
    }
  }
  return data;
}

/** Video colour bleed: the chroma smears a few pixels sideways while the brightness stays sharp. */
export function bleed(data, w, h, reach = 3) {
  const row = new Float32Array(w * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      row[x * 3] = data[i]; row[x * 3 + 1] = data[i + 1]; row[x * 3 + 2] = data[i + 2];
    }
    for (let x = 0; x < w; x++) {
      let cb = 0, cr = 0, n = 0;
      for (let k = Math.max(0, x - reach); k <= x; k++) {
        const r = row[k * 3], g = row[k * 3 + 1], b = row[k * 3 + 2];
        cb += -0.169 * r - 0.331 * g + 0.5 * b;
        cr += 0.5 * r - 0.419 * g - 0.081 * b;
        n++;
      }
      cb /= n; cr /= n;
      const i = (y * w + x) * 4, r = row[x * 3], g = row[x * 3 + 1], b = row[x * 3 + 2];
      const Y = 0.299 * r + 0.587 * g + 0.114 * b;
      data[i] = Y + 1.402 * cr;
      data[i + 1] = Y - 0.344 * cb - 0.714 * cr;
      data[i + 2] = Y + 1.772 * cb;
    }
  }
  return data;
}

/** One finished frame: a glitch if cutting, then the flicker gain and the palette (fixed 3-3-2 for the code-drawn
 * placeholders, the still's own adaptive palette with colour bleed for real stills). Every pixel ends on the palette. */
export function vhsFrame(data, w, h, { frame = 0, cut = 0, palette = null, lut = null } = {}) {
  const gain = 0.97 + 0.06 * hash01(frame, 3);
  if (cut > 0) glitch(data, w, h, cut, frame);
  if (palette && lut) { bleed(data, w, h); return ditherPalette(data, w, h, palette, lut, { gain }); }
  return dither332(data, w, h, { gain });
}

/** How many distinct colours an RGBA array uses (for tests). */
export function countColours(data) {
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  return seen.size;
}
