// The cold open (M5), a bait and switch in one continuous camera move.
//
//   0 s     It looks like plain usaciv with Australia: the whole continent, "★ Australia", no hologram, no 90s
//           palette, no game readouts. The prologue's battle is already running, unseen (battle mode with
//           {cinematic, hidden}), and its terrain tiles are painted in idle time, so nothing is painted mid-flight.
//   4.5 s   (or the first touch) The signal glitches, the brand flips to AUSCIV, the metal fades in, and the camera
//           flies one smooth path from the continent down to the commander's war rig (the camera's van Wijk zoom
//           path, no limits on the way), switching the engine's layers on with captions; the battle's shroud fades
//           in as it closes. On landing the battle takes the camera: "Click the war rig to take command".
//
// A key or click during the dive lands it at once.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DIVE_MS = 10500;
const CAPTIONS = [
  [0.02, "AUSCIV://BOOT  usaciv engine · 25 km hex grid · ETOPO1 relief · rule-based land cover"],
  [0.22, "HOLOGRAM COMMAND LAYER · ONLINE"],
  [0.42, "PROCEDURAL TERRAIN · mesas · spinifex · salt pans · always summer"],
  [0.6, "256-COLOUR DIGITISED PALETTE · 1995 MODE"],
  [0.78, "1 KM BATTLE GRID · 20 Hz DETERMINISTIC SIM · LIVE FEED: PILBARA"],
];

export function playIntro(app, { music, startBattle }) {
  const body = document.body;
  const brand = document.querySelector(".brand");
  const brandHTML = brand?.innerHTML;
  const toggles = Object.fromEntries((app.ui.mapToggles?.() || []).map((t) => [t.id, t.on]));
  let stage = "fake", wake = null, skip = false;

  body.classList.add("intro-fake");
  if (brand) brand.innerHTML = '<span class="brand-emblem" aria-hidden="true">★</span><span class="brand-text">Australia</span>';
  app.ui.setMapToggle("hologram", false);
  app.ui.setMapToggle("retro", false);
  // Every time: from black, on the whole continent at the furthest zoom (no flight out from wherever we were), with
  // the music silenced until the glitch brings the song in again from its top.
  const black = document.createElement("div");
  black.className = "intro-black";
  body.append(black);
  music?.stop({ fadeOut: 0.4 });
  app.home();
  const c = app.cam;
  if (c.flight) { c.x = c.flight.x1; c.y = c.flight.y1; c.scale = c.flight.s1; c.stop(); }
  app.requestDraw();
  requestAnimationFrame(() => requestAnimationFrame(() => black.classList.add("out")));
  setTimeout(() => black.remove(), 2600);

  const cap = document.createElement("div");
  cap.className = "intro-caption";
  cap.setAttribute("aria-live", "polite");
  const hint = document.createElement("div");
  hint.className = "intro-skip";
  hint.textContent = "Click or press any key to skip";
  hint.hidden = true;
  body.append(cap, hint);

  function onInput(e) {
    if (e.type === "keydown" && (e.metaKey || e.ctrlKey || e.altKey)) return;
    if (stage === "fake") { wake?.(); return; } // they took the bait: the show starts now
    if (stage === "dive") {
      skip = true;
      wake?.();
      if (e.type !== "wheel") { e.preventDefault(); e.stopPropagation(); } // (wheel listeners are passive)
    }
  }
  window.addEventListener("pointerdown", onInput, true);
  window.addEventListener("wheel", onInput, { capture: true, passive: true });
  window.addEventListener("keydown", onInput, true);
  const wait = (ms) => new Promise((r) => {
    const t = setTimeout(() => { wake = null; r(); }, ms);
    wake = () => { clearTimeout(t); wake = null; r(); };
  });

  let capTimer = 0;
  function say(text) {
    cap.classList.add("on");
    let n = 0;
    clearInterval(capTimer);
    capTimer = setInterval(() => { cap.textContent = text.slice(0, ++n); if (n >= text.length) clearInterval(capTimer); }, 20);
  }
  const glitch = (ms = 380) => { body.classList.add("intro-glitch"); setTimeout(() => body.classList.remove("intro-glitch"), ms); };

  async function run() {
    // The battle starts now, unseen; its tiles are painted while the bait is on screen.
    const ready = startBattle();
    let warmed = false;
    ready.then(() => {
      const step = () => { if (!app.battle?.terrain) return; warmed = app.battle.terrain.warm(10); if (!warmed) setTimeout(step, 16); };
      step();
    });
    await wait(4500);
    await ready;
    for (let k = 0; k < 120 && !warmed; k++) await sleep(25); // a slow machine finishes the tiles first

    // The switch.
    stage = "dive";
    glitch(650);
    music?.restart("intro", { fadeIn: 3.5 }); // the song from its top, every time
    await sleep(320);
    body.classList.remove("intro-fake");
    if (brand) brand.innerHTML = brandHTML;
    hint.hidden = false;
    app.battle.show();

    // One flight, the whole way down.
    const to = app.battle.startView;
    const cam = app.cam;
    cam.stop();
    cam.flyTo(to.x, to.y, to.scale, DIVE_MS);
    const t0 = performance.now();
    let next = 0, holo = false, retro = false;
    while (cam.flight && !skip) {
      const f = (performance.now() - t0) / DIVE_MS;
      while (next < CAPTIONS.length && f >= CAPTIONS[next][0]) say(CAPTIONS[next++][1]);
      if (!holo && f > 0.2) { holo = true; app.ui.setMapToggle("hologram", true); glitch(180); }
      if (!retro && f > 0.58) { retro = true; app.ui.setMapToggle("retro", true); glitch(220); }
      app.requestDraw();
      await sleep(50);
    }
    if (skip) {
      cam.flyTo(to.x, to.y, to.scale, 900);
      while (cam.flight) await sleep(50);
    }
  }

  return run().then(() => {
    stage = "done";
    window.removeEventListener("pointerdown", onInput, true);
    window.removeEventListener("wheel", onInput, { capture: true });
    window.removeEventListener("keydown", onInput, true);
    clearInterval(capTimer);
    body.classList.remove("intro-fake");
    if (brand && brand.innerHTML !== brandHTML) brand.innerHTML = brandHTML;
    for (const id of ["hologram", "retro"]) app.ui.setMapToggle(id, toggles[id] !== false);
    hint.remove();
    app.battle?.endCinematic();
    app.moved();
    music?.setLevel(0.4, 3); // the first mission starts: the score sits under the battle
    setTimeout(() => cap.classList.remove("on"), 1200);
    setTimeout(() => cap.remove(), 1800);
  });
}
