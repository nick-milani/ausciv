// Talking heads for the in-game cards: a character's Gemini portrait (tools/stills.mjs --heads) played as a cheap
// 1990s comms video, on purpose badly animated: four frames (base, mouth half open, mouth wide, blink) flipped at a
// few frames a second with uneven holds while they talk, an occasional blink when they don't, and the VHS filter
// (an adaptive 256-colour palette, colour bleed, a tracking glitch now and then). Falls back to the portrait drawn in
// code (stills.js) when the frames are missing.
//
//   const h = mountHead(el, "harrow", {size: 120})   h.talk(seconds)   h.stop()   h.destroy()

import { vhsFrame, medianCut, paletteLut } from "./vhs.js";
import { drawPortrait } from "./stills.js";

const FRAMES = ["base", "talk1", "talk2", "blink"];
const RES = 96; // the video's own resolution: low, it is a 1995 comms link
const sets = new Map(); // who → Promise<{img: {frame: HTMLImageElement}, palette, lut} | null>

function load(who) {
  if (!sets.has(who)) {
    sets.set(who, Promise.all(FRAMES.map((f) => new Promise((res) => {
      const im = new Image();
      im.onload = () => res([f, im]);
      im.onerror = () => res(null);
      im.src = `assets/heads/${who}-${f}.jpg`;
    }))).then((list) => {
      if (list.some((x) => !x)) return null;
      const img = Object.fromEntries(list);
      // One palette for the whole set, so frames do not shimmer against each other.
      const c = document.createElement("canvas");
      c.width = 48; c.height = 48;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img.base, 0, 0, 48, 48);
      const palette = medianCut(g.getImageData(0, 0, 48, 48).data, 256, 1);
      return { img, palette, lut: paletteLut(palette) };
    }));
  }
  return sets.get(who);
}

/** While a portrait loads: a head-and-shoulders silhouette on the comms screen, a scan line sweeping down it and a
 *  pulsing "connecting" bar, never a stand-in face. */
export function drawLoading(g, w, h, now, kind = "person") {
  const t = now / 1000;
  g.fillStyle = "#06101c"; g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(w / 2, h * 0.45, 2, w / 2, h * 0.45, w * 0.7);
  glow.addColorStop(0, "rgba(54,224,255,.16)"); glow.addColorStop(1, "rgba(54,224,255,0)");
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  const a = 0.22 + 0.1 * Math.sin(t * 4);
  g.fillStyle = `rgba(120,200,230,${a.toFixed(3)})`;
  if (kind === "scene") { // a cutscene still: an outback horizon, mesas and a lone tower, at the frame's own proportions
    const base = h * 0.7;
    g.beginPath(); g.moveTo(0, h); g.lineTo(0, base);
    const pts = [[0.08, 0], [0.14, -0.1], [0.24, -0.1], [0.28, 0], [0.46, -0.02], [0.52, -0.16], [0.64, -0.16], [0.7, 0], [0.86, 0.01], [0.9, -0.06], [0.96, -0.06], [1, 0]];
    for (const [x, dy] of pts) g.lineTo(w * x, base + dy * h);
    g.lineTo(w, h); g.closePath(); g.fill();
    g.fillRect(w * 0.78, base - h * 0.22, w * 0.012, h * 0.22); // the tower
    g.fillRect(w * 0.765, base - h * 0.22, w * 0.042, h * 0.012);
  } else { // a portrait: head and shoulders
    const s = Math.min(w, h);
    g.beginPath(); g.ellipse(w * 0.5, h * 0.4, s * 0.17, s * 0.2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(w * 0.5 - s * 0.38, h); g.quadraticCurveTo(w * 0.5 - s * 0.34, h * 0.66, w * 0.5, h * 0.64);
    g.quadraticCurveTo(w * 0.5 + s * 0.34, h * 0.66, w * 0.5 + s * 0.38, h); g.closePath(); g.fill();
  }
  const y = ((t * 0.6) % 1) * h; // the scan line
  const sl = g.createLinearGradient(0, y - h * 0.12, 0, y);
  sl.addColorStop(0, "rgba(54,224,255,0)"); sl.addColorStop(1, "rgba(54,224,255,.45)");
  g.fillStyle = sl; g.fillRect(0, y - h * 0.12, w, h * 0.12);
  for (let i = 0; i < 3; i++) { // three dots, "connecting…"
    const on = Math.floor(t * 3) % 3 >= i;
    g.fillStyle = on ? "rgba(54,224,255,.9)" : "rgba(54,224,255,.25)";
    const d = Math.max(4, Math.round(Math.min(w, h) / 24));
    g.fillRect(w * 0.5 - d * 2.5 + i * d * 2, h * 0.88, d, d);
  }
}

export function mountHead(el, who, { size = 120 } = {}) {
  const cv = document.createElement("canvas");
  cv.width = RES; cv.height = RES;
  cv.className = "talking-head";
  cv.style.width = cv.style.height = `${size}px`;
  el.append(cv);
  const g = cv.getContext("2d", { willReadFrequently: true });
  let set, talkUntil = 0, frame = "base", nextFlip = 0, raf = 0, alive = true, n = 0;
  load(who).then((s) => { set = s; });

  function pick(now) {
    if (now < nextFlip) return frame;
    if (now < talkUntil) {
      // Talking: mouth shapes in a lurching, not-quite-lip-synced order, held 90–260 ms each.
      const seq = ["talk1", "talk2", "base", "talk1", "base", "talk2", "talk1"];
      frame = seq[n++ % seq.length];
      nextFlip = now + 90 + Math.random() * 170;
    } else if (frame === "blink") {
      frame = "base";
      nextFlip = now + 1800 + Math.random() * 3200;
    } else {
      frame = Math.random() < 0.6 ? "blink" : "base";
      nextFlip = now + (frame === "blink" ? 130 : 1500 + Math.random() * 2500);
    }
    return frame;
  }

  function draw(now) {
    if (!alive) return;
    const f = pick(now);
    if (set) g.drawImage(set.img[f], 0, 0, RES, RES);
    else if (set === undefined) { drawLoading(g, RES, RES, now); raf = requestAnimationFrame(draw); return; }
    else drawPortrait(g, RES, RES, who === "foreman" ? "foreman" : who === "core" ? "core" : "harrow", now / 1000);
    const im = g.getImageData(0, 0, RES, RES);
    const glitch = Math.random() < 0.015 ? 0.5 : 0;
    vhsFrame(im.data, RES, RES, { frame: Math.floor(now / 80), cut: glitch, palette: set?.palette, lut: set?.lut });
    g.putImageData(im, 0, 0);
    raf = requestAnimationFrame(draw);
  }
  raf = requestAnimationFrame(draw);
  return {
    el: cv,
    /** Move the mouth for `secs` (default: about as long as a line takes to read). */
    talk(secs = 3) { talkUntil = performance.now() + secs * 1000; nextFlip = 0; },
    stop() { talkUntil = 0; },
    /** Is the mouth moving (a line being said)? */
    get talking() { return performance.now() < talkUntil; },
    destroy() { alive = false; cancelAnimationFrame(raf); cv.remove(); },
  };
}

/** Roughly how long a line takes to say, for talk(). */
export const sayTime = (text) => Math.min(9, 0.8 + String(text || "").length / 16);
