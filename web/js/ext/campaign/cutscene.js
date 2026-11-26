// The cutscene player (spec "Cutscenes": cheesy 90s FMV from stills). A scene is a list of shots; each shot holds a
// still (an image file if Nick has made it, else a placeholder drawn in code), a slow pan and zoom, a speaker and a
// subtitle. Frames are 320×200, run through the VHS filter (vhs.js), and scaled up with hard pixels; scan lines,
// the screen curve and flicker are CSS. Any key or tap skips the whole scene.
//
//   await playCutscene(scene)      scene = {title?, shots: [{still, image?, dur, from?, to?, speaker?, line, prompt}]}
//   from / to: [cx, cy, zoom] in 0..1 of the still (zoom 1 = the whole still), eased between over the shot.

import { FRAME_W, FRAME_H, vhsFrame } from "./vhs.js";
import { drawStill } from "./stills.js";

const SRC_W = 640, SRC_H = 400; // placeholder stills are painted at twice the frame size, for the pans
const CUT = 0.35; // seconds of tracking glitch at each cut

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
}

export function playCutscene(scene, { onShot } = {}) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "cutscene";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", scene.title || "Cutscene");
    el.innerHTML = `<div class="cs-screen"><canvas width="${FRAME_W}" height="${FRAME_H}"></canvas><div class="cs-lines"></div></div>
      <p class="cs-sub" aria-live="polite"><b class="cs-who"></b><span class="cs-line"></span></p>
      <p class="cs-skip">Tap or press any key to skip</p>`;
    document.body.append(el);
    const cv = el.querySelector("canvas");
    const g = cv.getContext("2d", { willReadFrequently: true });
    const who = el.querySelector(".cs-who"), line = el.querySelector(".cs-line");
    const src = document.createElement("canvas");
    src.width = SRC_W;
    src.height = SRC_H;
    const sg = src.getContext("2d");
    const shots = scene.shots || [];
    const images = shots.map((s) => loadImage(s.image));
    let k = -1, t0 = 0, raf = 0, frame = 0, done = false, img = null;

    function finish() {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey, true);
      el.classList.add("out");
      setTimeout(() => el.remove(), 250);
      resolve();
    }
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation(); // Esc skips the scene; it must not also open the menu
      finish();
    }
    window.addEventListener("keydown", onKey, true);
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); finish(); });

    async function next() {
      k++;
      if (k >= shots.length) return finish();
      img = await images[k];
      if (done) return;
      t0 = performance.now();
      const s = shots[k];
      who.textContent = s.speaker ? `${s.speaker}: ` : "";
      line.textContent = "";
      onShot?.(k, s);
    }

    function render(now) {
      if (done) return;
      const s = shots[k];
      const t = (now - t0) / 1000, dur = s.dur || 4;
      if (t >= dur) { next().then(() => { raf = requestAnimationFrame(render); }); return; }
      // Typewriter subtitles.
      const text = s.line || "";
      const n = Math.min(text.length, Math.floor(t * 38));
      if (line.textContent.length !== n) line.textContent = text.slice(0, n);
      // The still, panned and zoomed, into the 320×200 frame.
      const e = t / dur, ease = e * e * (3 - 2 * e);
      const [ax, ay, az] = s.from || [0.5, 0.5, 1], [bx, by, bz] = s.to || s.from || [0.5, 0.5, 1.12];
      const cx = ax + (bx - ax) * ease, cy = ay + (by - ay) * ease, z = az + (bz - az) * ease;
      let W = SRC_W, H = SRC_H, source = src;
      if (img) { source = img; W = img.naturalWidth; H = img.naturalHeight; }
      else { sg.clearRect(0, 0, SRC_W, SRC_H); drawStill(sg, SRC_W, SRC_H, s.still, now / 1000, s); }
      const vw = W / z, vh = H / z;
      const sx = Math.min(W - vw, Math.max(0, cx * W - vw / 2)), sy = Math.min(H - vh, Math.max(0, cy * H - vh / 2));
      g.imageSmoothingEnabled = true;
      g.drawImage(source, sx, sy, vw, vh, 0, 0, FRAME_W, FRAME_H);
      const im = g.getImageData(0, 0, FRAME_W, FRAME_H);
      const cut = t < CUT ? 1 - t / CUT : dur - t < 0.12 ? 0.4 : 0;
      vhsFrame(im.data, FRAME_W, FRAME_H, { frame: frame++, cut });
      g.putImageData(im, 0, 0);
      raf = requestAnimationFrame(render);
    }
    next().then(() => { if (!done) raf = requestAnimationFrame(render); });
  });
}
