// Retro: the early-90s digitised look (VGA era RTS). The last static layer (z 99) takes the finished cached map,
// drops it to chunky pixels, punches up saturation and contrast (the art of the era was vivid), snaps every pixel to a
// fixed 64-colour palette with 4×4 ordered (Bayer) dithering and
// scales it back up with hard edges. It runs once per cache render (when the view settles), never per frame.
//
// Toggle with P or the "90s pixels" switch in the Map layers menu (kept in the URL hash, layers=).
// window.__app.retro.set({pixel: 3}) changes the pixel size (css px per pixel, 1–6).

// The AUSCIV 1995 palette (64 colours): outback earths and rusts, scrub and forest greens, sea navies, the hologram's cyan and
// magenta, steel greys, salt whites and warning ambers. Every colour the map can show is one of these.
export const PALETTE = [
  // earth, ochre, sand
  "#1e0e06", "#3a1a0a", "#5a2a10", "#7a3a16", "#9a4e20", "#b8642c", "#cc7e3c", "#dc9a52", "#e8b46c", "#f2cc8a", "#f8e2b0",
  // rust and red
  "#4a1410", "#7a2418", "#a83a22", "#cc5634", "#e2784c",
  // olive, straw
  "#4a4420", "#6e6430", "#8e8240", "#ae9e52", "#cab86a", "#e0d08a",
  // greens, yellow-greens and savanna golds
  "#0c1e0e", "#163218", "#224a22", "#30622c", "#447a36", "#5c9240", "#7aa84c", "#9cbe60",
  "#6e8a2c", "#94a83a", "#bcc456", "#a88a2a", "#c8a43a", "#e0c050",
  // teal (floodplains, shallow sea)
  "#123c38", "#1e5a50", "#2e7a6a", "#4e9a84",
  // sea and night
  "#03060e", "#07101e", "#0c1a30", "#122644", "#18345a", "#204670", "#2a5a88", "#3a72a2", "#5290be",
  // hologram
  "#0e7ea4", "#1eb4dc", "#4ee4ff", "#b4f6ff", "#6a1258", "#b02a94", "#ff5cd0",
  // steel and salt
  "#141418", "#2c2c34", "#4a4a54", "#706e78", "#9a98a0", "#c6c4c8", "#ece8e2", "#fffaf0",
  // amber
  "#ffb43a", "#ffe08a",
];

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
const SPREAD = 20; // dither amplitude in RGB units: a little under half the step between neighbouring shades

/** 32×32×32 lookup: RGB (5 bits a channel) → palette index of the nearest colour (weighted RGB distance). */
function buildLut(pal) {
  const rgb = pal.map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)));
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
  return { lut, rgb };
}

/** Quantise an ImageData in place: ordered dither, then the palette lookup. */
export function quantize(img, { lut, rgb }) {
  const d = img.data, W = img.width;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const t = BAYER4[((((p / W) | 0) & 3) << 2) | ((p % W) & 3)] * SPREAD;
    const r = Math.max(0, Math.min(255, d[i] + t)), g = Math.max(0, Math.min(255, d[i + 1] + t)), b = Math.max(0, Math.min(255, d[i + 2] + t));
    const c = rgb[lut[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)]];
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
    d[i + 3] = 255;
  }
  return img;
}

export function install(app) {
  const st = { on: true, pixel: 3 };
  let table = null;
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
    visible: () => st.on,
    sig: () => `${st.pixel}`,
    draw(ctx, vp, w, o) {
      table ??= buildLut(PALETTE);
      const cv = ctx.canvas;
      const k = Math.max(1, Math.round(st.pixel * o.dpr)); // device px per retro pixel
      const sw = Math.ceil(cv.width / k), sh = Math.ceil(cv.height / k);
      if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = "medium";
      sctx.clearRect(0, 0, sw, sh);
      sctx.filter = "saturate(1.35) contrast(1.1)";
      sctx.drawImage(cv, 0, 0, sw, sh);
      sctx.filter = "none";
      sctx.putImageData(quantize(sctx.getImageData(0, 0, sw, sh), table), 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, sw * k, sh * k);
    },
  });

  app.ui.addMapToggle({
    id: "retro", label: "90s pixels", icon: "▦", title: "Early-90s digitised look: chunky pixels, 64-colour palette, dithering (P)", default: true,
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
      if (pixel != null) st.pixel = Math.max(1, Math.min(6, Math.round(+pixel) || 3));
      sync();
    },
  };
  sync();
}
