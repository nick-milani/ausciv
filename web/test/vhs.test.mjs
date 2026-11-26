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
