// Retro: the mid-90s digitised look (C&C, Red Alert, Mortal Kombat). Those games drew detailed, pre-rendered or
// digitised sprites at full resolution; what made them look "digitised" was the 256-colour palette, built from colour
// ramps (16 shades per hue), which posterises smooth shading into fine bands with a slight grain.
//
// The last pass on the cached map (static layer, z 89, before the state names so text stays crisp): every pixel at
// full device resolution gets a mild saturation lift, a whisper of ordered dither, and snaps to the AUSCIV 256-colour
// ramp palette. It runs once per cache render (when the view settles), never per frame.
//
// Toggle with P or the "90s palette" switch in the Map layers menu (kept in the URL hash, layers=).
// window.__app.retro.set({pixel: 2}) coarsens it (css px per pixel). Default 1: one palette pixel per css px, which is
// full resolution on a standard screen and keeps Retina screens fast (the era ran at 640×480).

// 16 ramps × 16 shades = 256 colours, like the VGA palettes of the era: each ramp runs dark → base → light.
const RAMPS = [
  ["earth", "#1a0c04", "#b8642c", "#fbe6b8"],
  ["rust", "#200604", "#b03a20", "#ffc0a0"],
  ["sand", "#201a08", "#b8a050", "#fff4c8"],
  ["gold", "#181406", "#a8902a", "#f8e890"],
  ["green", "#041006", "#3e7a30", "#d8f0a0"],
  ["forest", "#020a04", "#1f5a34", "#a0d090"],
  ["savanna", "#141806", "#8aa03a", "#eef4b0"],
  ["teal", "#021412", "#2e7a6a", "#b8f0e0"],
  ["sea", "#01040c", "#1e4a72", "#a8d8f8"],
  ["night", "#000208", "#0c1a30", "#5a7aa8"],
  ["cyan", "#001420", "#1eb4dc", "#e8fcff"],
  ["magenta", "#14000e", "#b02a94", "#ffd8f4"],
  ["steel", "#08080a", "#706e78", "#ffffff"],
  ["skin", "#1c0e08", "#a8684a", "#ffe0c8"], // a wide range of skin tones, dark to light, for the units
  ["fire", "#200800", "#e8901a", "#fff4b0"],
  ["lagoon", "#001a1c", "#1ec8c8", "#e8fffc"], // always-summer turquoise shallows
];
const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const lerp = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));

/** The 256 palette colours as [r, g, b], ramp by ramp (index = ramp * 16 + shade). */
export const PALETTE = RAMPS.flatMap(([, d, m, l]) => {
  const D = hex(d), M = hex(m), L = hex(l);
  return Array.from({ length: 16 }, (_, k) => (k < 8 ? lerp(D, M, k / 8) : lerp(M, L, (k - 8) / 7)));
});

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
const SPREAD = 7; // dither amplitude (RGB units): just enough to turn banding into grain
const SATURATE = 1.18;

/** 32×32×32 lookup: RGB (5 bits a channel) → palette index of the nearest colour (weighted "redmean" distance). */
function buildLut(rgb) {
  const lut = new Uint8Array(32 * 32 * 32);
  for (let r = 0; r < 32; r++) {
    for (let g = 0; g < 32; g++) {
      for (let b = 0; b < 32; b++) {
        const R = r * 8 + 4, G = g * 8 + 4, B = b * 8 + 4;
        let best = 0, bd = Infinity;
        for (let k = 0; k < rgb.length; k++) {
          const [pr, pg, pb] = rgb[k];
          const rm = (R + pr) / 2;
          const d = (2 + rm / 256) * (R - pr) ** 2 + 4 * (G - pg) ** 2 + (2 + (255 - rm) / 256) * (B - pb) ** 2;
          if (d < bd) { bd = d; best = k; }
        }
        lut[(r << 10) | (g << 5) | b] = best;
      }
    }
  }
  return lut;
}

/** Quantise an ImageData in place: saturation lift, a light ordered dither, then the palette lookup. Row by row with
 * integer maths and a packed palette, so a 1440×900 frame takes about 30 ms. */
export function quantize(img, lut, rgb = PALETTE) {
  const d = img.data, W = img.width, H = img.height;
  const S = Math.round(SATURATE * 256), Y = 256 - S;
  const dith = BAYER4.map((v) => Math.round(v * SPREAD));
  for (let y = 0, i = 0; y < H; y++) {
    const row = (y & 3) << 2;
    for (let x = 0; x < W; x++, i += 4) {
      const t = dith[row | (x & 3)];
      const r0 = d[i], g0 = d[i + 1], b0 = d[i + 2];
      const l = (77 * r0 + 150 * g0 + 29 * b0) >> 8;
      let r = ((l * Y + r0 * S) >> 8) + t, g = ((l * Y + g0 * S) >> 8) + t, b = ((l * Y + b0 * S) >> 8) + t;
      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;
      const c = rgb[lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]];
      d[i] = c[0];
      d[i + 1] = c[1];
      d[i + 2] = c[2];
      d[i + 3] = 255;
    }
  }
  return img;
}

export function install(app) {
  const st = { on: true, pixel: 1 };
  let lut = null;
  const small = document.createElement("canvas");
  const sctx = small.getContext("2d", { willReadFrequently: true });

  const sync = () => {
    document.body.classList.toggle("retro", st.on);
    app.requestDraw();
  };

  app.registerStaticLayer({
    id: "retro",
    z: 89, // after the terrain, cities, borders and hologram; before the state names, which stay crisp
    snapshot: true,
    visible: () => st.on && app.mode !== "battle", // never in a battle: vector art, and the pixel readback costs 150-250 ms a re-render
    sig: () => `${st.pixel}`,
    draw(ctx, vp, w, o) {
      lut ??= buildLut(PALETTE);
      const cv = ctx.canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (!st.pixel) {
        // Full device resolution: quantise the cache in place (slow on GPU canvases: a pixel readback).
        ctx.putImageData(quantize(ctx.getImageData(0, 0, cv.width, cv.height), lut), 0, 0);
        return;
      }
      const k = Math.max(1, Math.round(st.pixel * o.dpr)); // device px per retro pixel
      const sw = Math.ceil(cv.width / k), sh = Math.ceil(cv.height / k);
      if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = "high";
      sctx.drawImage(cv, 0, 0, sw, sh);
      sctx.putImageData(quantize(sctx.getImageData(0, 0, sw, sh), lut), 0, 0);
      ctx.imageSmoothingEnabled = st.pixel <= 1; // at 1 css px a soft upscale reads as CRT, not as blocks
      ctx.drawImage(small, 0, 0, sw * k, sh * k);
    },
  });

  app.ui.addMapToggle({
    id: "retro", label: "90s palette", icon: "▦", title: "Mid-90s digitised look: a 256-colour ramp palette (P)", default: false,
    get: () => st.on,
    set: (v) => { st.on = !!v; sync(); },
  });

  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "p" || e.key === "P") app.ui.setMapToggle("retro", !st.on);
  });

  app.retro = {
    get on() { return st.on; },
    toggle: () => app.ui.setMapToggle("retro", !st.on),
    set({ pixel } = {}) {
      if (pixel != null) st.pixel = Math.max(0, Math.min(6, Math.round(+pixel)));
      sync();
    },
    palette: PALETTE,
    /** Snap a canvas to the palette in place (sprites drawn outside the cached map: buildings, icons). */
    quantizeCanvas(cv) {
      if (!st.on) return cv;
      lut ??= buildLut(PALETTE);
      const g = cv.getContext("2d", { willReadFrequently: true });
      const img = g.getImageData(0, 0, cv.width, cv.height);
      const alpha = Uint8ClampedArray.from(img.data.filter((_, k) => k % 4 === 3));
      quantize(img, lut);
      for (let k = 0; k < alpha.length; k++) img.data[k * 4 + 3] = alpha[k]; // keep transparency
      g.putImageData(img, 0, 0);
      return cv;
    },
  };
  sync();
}
