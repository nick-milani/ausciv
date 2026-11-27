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

export function mountHead(el, who, { size = 120 } = {}) {
  const cv = document.createElement("canvas");
  cv.width = RES; cv.height = RES;
  cv.className = "talking-head";
  cv.style.width = cv.style.height = `${size}px`;
  el.append(cv);
  const g = cv.getContext("2d", { willReadFrequently: true });
  let set = null, talkUntil = 0, frame = "base", nextFlip = 0, raf = 0, alive = true, n = 0;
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
