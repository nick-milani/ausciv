// Generated sprites (spec "Period look"): buildings and units are pre-rendered-looking art made with PixelLab
// (web/assets/sprites/, listed in manifest.json); terrain stays generated in code. Each picture is trimmed to its
// alpha bounds once loaded. The Deep Seam reuses the Compact's buildings, recoloured darker with ember trim.
// Until a picture has loaded (or if one is missing) the renderer falls back to the code-drawn art.

const BASE = new URL("../../../assets/sprites/", import.meta.url);
const USE_SPRITES = false;
const store = new Map(); // key -> { img: canvas, bbox: [x0, y0, x1, y1] }
let manifest = null;
let loading = null;

function trim(img) {
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth;
  cv.height = img.naturalHeight;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
  for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
    if (d[(y * cv.width + x) * 4 + 3] > 24) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  return { img: cv, bbox: [x0, y0, x1 + 1, y1 + 1] };
}

function loadImage(src) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = new URL(src, BASE).href;
  });
}

/** Load the manifest and every picture it lists (once). Resolves when all are in (missing ones are skipped). */
export function loadSprites() {
  // Retired: the battle art is drawn in code (vector.js, vbuildings.js, vunits.js). The generated sprites stay on disk
  // for the gallery's history, but are not loaded.
  if (!USE_SPRITES) return (loading = Promise.resolve());
  if (loading) return loading;
  loading = (async () => {
    try {
      const r = await fetch(new URL("manifest.json", BASE));
      if (!r.ok) return;
      manifest = await r.json();
    } catch {
      return;
    }
    const jobs = [];
    for (const [type, src] of Object.entries(manifest.buildings || {})) {
      jobs.push(loadImage(src).then((im) => { const t = im && trim(im); if (t) store.set(`b:${type}`, t); }));
    }
    for (const [type, u] of Object.entries(manifest.units || {})) {
      const variants = u.variants || [u.dirs];
      variants.forEach((dirs, v) => dirs.forEach((src, d) => {
        jobs.push(loadImage(src).then((im) => { const t = im && trim(im); if (t) store.set(`u:${type}:${v}:${d}`, t); }));
      }));
      // Walk cycles: walk[variant][facing] = [frame paths] (the same facings order).
      (u.walk || []).forEach((dirs, v) => dirs.forEach((frames, d) => frames.forEach((src, f) => {
        jobs.push(loadImage(src).then((im) => { const t = im && trim(im); if (t) store.set(`u:${type}:${v}:${d}:w${f}`, t); }));
      })));
    }
    await Promise.all(jobs);
  })();
  return loading;
}

const recoloured = new Map();
/** The Deep Seam look: darker, with the Compact's gold pushed to ember orange. */
function deepseam(t) {
  const cv = document.createElement("canvas");
  cv.width = t.img.width;
  cv.height = t.img.height;
  const g = cv.getContext("2d", { willReadFrequently: true });
  g.drawImage(t.img, 0, 0);
  const im = g.getImageData(0, 0, cv.width, cv.height);
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    const warm = r > b + 30 && gg > b + 10; // gold and ochre
    if (warm) {
      d[i] = Math.min(255, r * 0.95 + 10);
      d[i + 1] = gg * 0.5;
      d[i + 2] = b * 0.35;
    } else {
      d[i] = r * 0.62;
      d[i + 1] = gg * 0.6;
      d[i + 2] = b * 0.66;
    }
  }
  g.putImageData(im, 0, 0);
  return { img: cv, bbox: t.bbox };
}

/** A building's picture for this faction, or null (not loaded / none). */
export function buildingSprite(type, faction) {
  const t = store.get(`b:${type}`);
  if (!t) return null;
  if (faction !== "deepseam") return t;
  if (!recoloured.has(type)) recoloured.set(type, deepseam(t));
  return recoloured.get(type);
}

let quantizer = null;
/** The 90s palette pass for unit pictures (each is snapped once, when first drawn). */
export function setQuantizer(fn) {
  if (fn !== quantizer) { quantizer = fn; snapped.clear(); }
}
const snapped = new Map();

/** How many walk frames a unit type has (0 = none: the renderer bobs the standing frame). */
export function walkFrames(type) {
  const w = manifest?.units?.[type]?.walk;
  return w?.[0]?.[0]?.length || 0;
}

/** A unit's picture for facing `dir` (rad, 0 = east, y down), skin variant and faction, or null. `frame` >= 0 picks
 * a walk-cycle frame (falling back to the standing frame if that one is missing). */
export function unitSprite(type, dir, variantSeed = 0, faction = null, frame = -1) {
  const u = manifest?.units?.[type];
  if (!u) return null;
  const nv = u.variants ? u.variants.length : 1;
  const v = Math.floor(variantSeed * nv) % nv;
  // Manifest facings run south, south-east, east, north-east, north, north-west, west, south-west (screen angles).
  const a = Math.atan2(Math.sin(dir), Math.cos(dir)); // -pi..pi, 0 = east, pi/2 = south
  const k = ((Math.round((Math.PI / 2 - a) / (Math.PI / 4)) % 8) + 8) % 8;
  let key = `u:${type}:${v}:${k}`;
  if (frame >= 0 && store.has(`${key}:w${frame}`)) key = `${key}:w${frame}`;
  const t = store.get(key);
  if (!t) return null;
  const sk = `${key}:${faction === "deepseam" ? "d" : ""}`;
  let out = snapped.get(sk);
  if (!out) {
    out = faction === "deepseam" ? deepseam(t) : { img: copy(t.img), bbox: t.bbox };
    if (quantizer) quantizer(out.img);
    snapped.set(sk, out);
  }
  return out;
}

function copy(src) {
  const cv = document.createElement("canvas");
  cv.width = src.width;
  cv.height = src.height;
  cv.getContext("2d").drawImage(src, 0, 0);
  return cv;
}

export const spritesReady = () => manifest !== null;
