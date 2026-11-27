// The cutscene player (spec "Cutscenes": cheesy 90s FMV from stills). A scene is a list of shots; each shot holds a
// still (an image file made with Gemini by tools/stills.mjs, else a placeholder drawn in code), a slow pan and zoom, a speaker and a
// subtitle. Frames are 320×200, run through the VHS filter (vhs.js), and scaled up with hard pixels; scan lines,
// the screen curve and flicker are CSS. A click, tap or key skips to the next shot; holding it fills a ring and skips
// the whole scene (Esc skips it at once). Input is ignored for a short grace (a click left over from the battle that
// just ended must not throw the scene away).
//
//   await playCutscene(scene)      scene = {title?, shots: [{still, image?, dur, from?, to?, speaker?, line, prompt}]}
//   from / to: [cx, cy, zoom] in 0..1 of the still (zoom 1 = the whole still), eased between over the shot.

import { FRAME_W, FRAME_H, vhsFrame, medianCut, paletteLut } from "./vhs.js";
import { drawStill } from "./stills.js";
import { drawLoading } from "./heads.js";
import { esc, forTouch, isTouch } from "../../format.js";
import { villain } from "../../ui/villain.js";

const SRC_W = 640, SRC_H = 400; // placeholder stills are painted at twice the frame size, for the pans
const CUT = 0.35; // seconds of tracking glitch at each cut

/** A still and its own 256-colour palette (median cut over a small copy), or null if there is no file. */
function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const im = new Image();
    im.onload = () => {
      const c = document.createElement("canvas");
      c.width = 160;
      c.height = Math.round((160 * im.naturalHeight) / im.naturalWidth);
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(im, 0, 0, c.width, c.height);
      const palette = medianCut(g.getImageData(0, 0, c.width, c.height).data, 256, 1);
      resolve({ im, palette, lut: paletteLut(palette) });
    };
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
      <p class="cs-skip">${forTouch("Click: next shot · Hold: skip all")}</p>
      <svg class="cs-hold" viewBox="0 0 48 48" aria-hidden="true"><circle class="bg" cx="24" cy="24" r="20"/>
        <circle class="fg" cx="24" cy="24" r="20" pathLength="100"/><text x="24" y="28">SKIP</text></svg>`;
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
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", cancelHold, true);
      cancelAnimationFrame(holdRaf);
      el.classList.add("out");
      setTimeout(() => el.remove(), 250);
      resolve();
    }
    const born = performance.now(), GRACE = 1500;
    const early = () => performance.now() - born < GRACE;
    const hint = el.querySelector(".cs-skip");
    if (hint) { hint.style.visibility = "hidden"; setTimeout(() => { hint.style.visibility = ""; }, GRACE); }
    // Click / key: the next shot. Hold it (HOLD ms, the ring fills): the whole scene. Esc: the whole scene at once.
    const HOLD = 900;
    const ring = el.querySelector(".cs-hold"), fg = ring.querySelector(".fg");
    let holdAt = 0, holdKey = null, holdRaf = 0;
    function skipShot() {
      if (done || k < 0 || k >= shots.length) return;
      t0 = performance.now() - (shots[k].dur || 4) * 1000; // the render loop cuts to the next shot (or ends the scene)
    }
    function startHold(x, y) {
      holdAt = performance.now();
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      fg.style.strokeDashoffset = "100";
      const tick = (now) => {
        if (!holdAt || done) return;
        const f = Math.min(1, (now - holdAt) / HOLD);
        if (now - holdAt > 160) ring.classList.add("on"); // a quick click shows no ring
        fg.style.strokeDashoffset = String(100 - f * 100);
        if (f >= 1) { holdAt = 0; finish(); return; }
        holdRaf = requestAnimationFrame(tick);
      };
      holdRaf = requestAnimationFrame(tick);
    }
    function cancelHold() { holdAt = 0; holdKey = null; cancelAnimationFrame(holdRaf); ring.classList.remove("on"); }
    function release() {
      if (!holdAt) return;
      cancelHold();
      skipShot(); // let go before the ring filled: just this shot
    }
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation(); // keys belong to the scene; Esc must not also open the menu
      if (early() || e.repeat || holdAt) return;
      if (e.key === "Escape") return finish();
      const r = el.querySelector(".cs-skip").getBoundingClientRect();
      holdKey = e.key;
      startHold(r.left - 30, r.top + r.height / 2);
    }
    function onKeyUp(e) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === holdKey) release();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", cancelHold, true);
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (early() || holdAt || e.button > 0) return;
      startHold(e.clientX, e.clientY);
    });

    async function next() {
      k++;
      if (k >= shots.length) return finish();
      // A still that is still on its way: a silhouette and a loading animation on the screen, never a stand-in.
      let waiting = true, lr = 0;
      const spin = (now) => { if (!waiting || done) return; drawLoading(g, FRAME_W, FRAME_H, now, "scene"); lr = requestAnimationFrame(spin); };
      lr = requestAnimationFrame(spin);
      img = await images[k];
      waiting = false; cancelAnimationFrame(lr);
      if (done) return;
      t0 = performance.now();
      const s = shots[k];
      who.textContent = s.speaker ? `${s.speaker}: ` : "";
      line.textContent = ""; line.dataset.n = "0";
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
      if (line.dataset.n !== String(n)) { line.dataset.n = n; line.innerHTML = villain(esc(text.slice(0, n))); } // Core Zero lights up once typed
      // The still, panned and zoomed, into the 320×200 frame.
      const e = t / dur, ease = e * e * (3 - 2 * e);
      const [ax, ay, az] = s.from || [0.5, 0.5, 1], [bx, by, bz] = s.to || s.from || [0.5, 0.5, 1.12];
      const cx = ax + (bx - ax) * ease, cy = ay + (by - ay) * ease, z = az + (bz - az) * ease;
      let W = SRC_W, H = SRC_H, source = src;
      if (img) { source = img.im; W = img.im.naturalWidth; H = img.im.naturalHeight; }
      else { sg.clearRect(0, 0, SRC_W, SRC_H); drawStill(sg, SRC_W, SRC_H, s.still, now / 1000, s); }
      // Crop to the frame's 16:10 (a 16:9 still loses a sliver at the sides; nothing is stretched).
      let vw = W / z, vh = (vw * FRAME_H) / FRAME_W;
      if (vh > H / z) { vh = H / z; vw = (vh * FRAME_W) / FRAME_H; }
      const sx = Math.min(W - vw, Math.max(0, cx * W - vw / 2)), sy = Math.min(H - vh, Math.max(0, cy * H - vh / 2));
      g.imageSmoothingEnabled = true;
      g.drawImage(source, sx, sy, vw, vh, 0, 0, FRAME_W, FRAME_H);
      const im = g.getImageData(0, 0, FRAME_W, FRAME_H);
      const cut = t < CUT ? 1 - t / CUT : dur - t < 0.12 ? 0.4 : 0;
      vhsFrame(im.data, FRAME_W, FRAME_H, { frame: frame++, cut, palette: img?.palette, lut: img?.lut });
      g.putImageData(im, 0, 0);
      raf = requestAnimationFrame(render);
    }
    next().then(() => { if (!done) raf = requestAnimationFrame(render); });
  });
}
