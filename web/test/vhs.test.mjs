// M5 cutscene filter, headless: the 90s FMV look as pure pixel functions (web/js/ext/campaign/vhs.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { FRAME_W, FRAME_H, PALETTE, downsample, dither332, vhsFrame, glitch, staticNoise, countColours } from "../js/ext/campaign/vhs.js";

/** A smooth 640×400 test card: colour gradients and a bright disc, far more than 256 colours. */
function sample(w = 640, h = 400) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, disc = Math.hypot(x - w * 0.6, y - h * 0.45) < h * 0.2;
    d[i] = disc ? 255 : (x / w) * 255;
    d[i + 1] = disc ? 230 : (y / h) * 200;
    d[i + 2] = disc ? 120 : ((x + y) / (w + h)) * 255;
    d[i + 3] = 255;
  }
  return d;
}

test("the palette is 256 colours, 3-3-2 bits", () => {
  assert.equal(PALETTE.length, 256);
  assert.equal(new Set(PALETTE.map((c) => c.join())).size, 256);
});

test("a frame is 320×200, and every pixel is a palette colour after the dither", () => {
  const src = sample();
  assert.ok(countColours(src) > 1000);
  const f = downsample(src, 640, 400);
  assert.equal(f.length, FRAME_W * FRAME_H * 4);
  dither332(f, FRAME_W, FRAME_H);
  const pal = new Set(PALETTE.map(([r, g, b]) => (r << 16) | (g << 8) | b));
  for (let i = 0; i < f.length; i += 4) assert.ok(pal.has((f[i] << 16) | (f[i + 1] << 8) | f[i + 2]), `pixel ${i / 4} off the palette`);
  const n = countColours(f);
  assert.ok(n > 30 && n <= 256, `${n} colours`);
});

test("the dither keeps the picture: mean brightness within a few percent", () => {
  const f = downsample(sample(), 640, 400);
  const mean = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4) / 3; };
  const before = mean(f);
  dither332(f, FRAME_W, FRAME_H);
  assert.ok(Math.abs(mean(f) - before) < before * 0.05);
});

test("cuts glitch, deterministically, and still end on the palette", () => {
  const a = downsample(sample(), 640, 400), b = a.slice(), c = a.slice();
  vhsFrame(a, FRAME_W, FRAME_H, { frame: 7, cut: 0.8 });
  vhsFrame(b, FRAME_W, FRAME_H, { frame: 7, cut: 0.8 });
  vhsFrame(c, FRAME_W, FRAME_H, { frame: 7, cut: 0 });
  assert.deepEqual(a, b, "same frame, same glitch");
  assert.notDeepEqual(a, c, "the cut shows");
  assert.ok(countColours(a) <= 256);
  const g = downsample(sample(), 640, 400);
  assert.equal(glitch(g, FRAME_W, FRAME_H, 0), g, "no cut, no change");
});

test("static is grey noise", () => {
  const d = staticNoise(new Uint8ClampedArray(FRAME_W * FRAME_H * 4), FRAME_W, FRAME_H, 3);
  for (let i = 0; i < 400; i += 4) assert.ok(d[i] === d[i + 1] && d[i + 1] === d[i + 2] && d[i + 3] === 255);
  assert.ok(countColours(d) > 100);
});

test("real stills get their own 256-colour palette (median cut), with colour bleed, and stay on it", async () => {
  const { medianCut, paletteLut, ditherPalette, bleed } = await import("../js/ext/campaign/vhs.js");
  const f = downsample(sample(), 640, 400);
  const pal = medianCut(f, 256, 1);
  assert.ok(pal.length <= 256 && pal.length > 100, `${pal.length} colours`);
  const lut = paletteLut(pal);
  const g = f.slice();
  vhsFrame(g, FRAME_W, FRAME_H, { frame: 2, palette: pal, lut });
  const set = new Set(pal.map(([r, gg, b]) => (r << 16) | (gg << 8) | b));
  for (let i = 0; i < g.length; i += 4) assert.ok(set.has((g[i] << 16) | (g[i + 1] << 8) | g[i + 2]));
  // The adaptive palette keeps the picture closer than the fixed 3-3-2 one.
  const err = (a) => { let e = 0; for (let i = 0; i < a.length; i += 4) e += Math.abs(a[i] - f[i]) + Math.abs(a[i + 1] - f[i + 1]) + Math.abs(a[i + 2] - f[i + 2]); return e; };
  const fixed = dither332(f.slice(), FRAME_W, FRAME_H);
  const adaptive = ditherPalette(f.slice(), FRAME_W, FRAME_H, pal, lut);
  assert.ok(err(adaptive) < err(fixed), "adaptive beats 3-3-2");
  // Bleed keeps brightness: a grey ramp stays grey.
  const grey = new Uint8ClampedArray(8 * 1 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i >> 2) * 30));
  bleed(grey, 8, 1);
  for (let i = 0; i < grey.length; i += 4) assert.ok(Math.abs(grey[i] - grey[i + 1]) < 3 && Math.abs(grey[i + 1] - grey[i + 2]) < 3);
});
