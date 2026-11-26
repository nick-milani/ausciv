// The 90s FMV look for cutscenes (spec "Cutscenes"), as pure functions over RGBA pixel arrays so they run (and are
// tested) without a DOM: a 320×200 frame snapped to a 256-colour palette (3-3-2 bits) with an ordered dither, a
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

/** One finished frame: a glitch if cutting, then the flicker gain, the palette and the dither. */
export function vhsFrame(data, w, h, { frame = 0, cut = 0 } = {}) {
  const gain = 0.97 + 0.06 * hash01(frame, 3);
  if (cut > 0) glitch(data, w, h, cut, frame);
  return dither332(data, w, h, { gain }); // last, so every pixel of the frame is a palette colour
}

/** How many distinct colours an RGBA array uses (for tests). */
export function countColours(data) {
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  return seen.size;
}
