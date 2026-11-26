// The cold open's bait and switch (M5). A bare link first looks like plain usaciv, just with Australia: the flat hex
// map, "★ Australia" in the corner, no hologram, no 90s palette, no game readouts. A few seconds in, the signal
// glitches, the brand flips to AUSCIV, and the camera dives on the Pilbara as a tech demo of the engine, switching
// each layer on with a caption (relief and cover, the hologram, the terrain art, the 256-colour palette), down to the
// 1 km battle grid, where the prologue's battle is already being fought. Then "Click the war rig to take command".
//
// Touching the map during the fake phase starts the dive at once; a key or click during the dive skips to the battle.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function playIntro(app, { battleCell = [70, 42], origin = [498, 1407], onBattle }) {
  let stage = "fake", skip = false, wake = null;
  const body = document.body;
  const brand = document.querySelector(".brand");
  const brandHTML = brand?.innerHTML;
  const toggles = Object.fromEntries((app.ui.mapToggles?.() || []).map((t) => [t.id, t.on]));
  const restoreLayers = () => {
    for (const id of ["hologram", "retro"]) app.ui.setMapToggle(id, toggles[id] !== false);
  };

  body.classList.add("intro-fake");
  if (brand) brand.innerHTML = '<span class="brand-emblem" aria-hidden="true">★</span><span class="brand-text">Australia</span>';
  app.ui.setMapToggle("hologram", false);
  app.ui.setMapToggle("retro", false);
  app.home();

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
    if (stage === "fake") { wake?.(); return; } // they took the bait: start the show now
    if (stage === "dive") {
      skip = true;
      wake?.();
      if (e.type !== "wheel") { e.preventDefault(); e.stopPropagation(); } // (wheel listeners are passive)
    }
  }
  window.addEventListener("pointerdown", onInput, true);
  window.addEventListener("wheel", onInput, { capture: true, passive: true });
  window.addEventListener("keydown", onInput, true);

  /** Wait up to ms (cut short by input); true if the intro is being skipped. */
  const beat = (ms) => new Promise((r) => { const t = setTimeout(() => { wake = null; r(skip); }, ms); wake = () => { clearTimeout(t); wake = null; r(skip); }; });
  let capTimer = 0;
  function say(text) {
    cap.classList.remove("on");
    void cap.offsetWidth;
    cap.textContent = "";
    cap.classList.add("on");
    let n = 0;
    clearInterval(capTimer);
    capTimer = setInterval(() => { cap.textContent = text.slice(0, ++n); if (n >= text.length) clearInterval(capTimer); }, 22);
  }
  const glitch = (ms = 380) => { body.classList.add("intro-glitch"); setTimeout(() => body.classList.remove("intro-glitch"), ms); };
  const fly = (x, y, s, ms) => app.flyTo(x, y, s, ms);

  const bx = origin[0] + battleCell[0], by = origin[1] + battleCell[1];
  const home = { s: app.cam.scale };

  async function run() {
    await beat(4800); // the bait: it is just usaciv, with Australia
    stage = "dive";
    hint.hidden = false;
    glitch(520);
    await sleep(260);
    body.classList.remove("intro-fake");
    if (brand) brand.innerHTML = brandHTML;
    say("AUSCIV://BOOT  usaciv engine · 25 km hex grid · ETOPO1 relief · rule-based land cover");
    fly(bx - 120, by - 40, home.s * 3.2, 1800);
    if (await beat(2300)) return;
    app.ui.setMapToggle("hologram", true);
    glitch(200);
    say("HOLOGRAM COMMAND LAYER · ONLINE");
    fly(bx - 30, by, Math.min(app.cam.maxScale ?? 6, home.s * 10), 1900);
    if (await beat(2300)) return;
    say("PROCEDURAL TERRAIN · mesas · spinifex · salt pans · always summer");
    fly(bx, by, app.cam.maxScale ?? 6, 1800);
    if (await beat(2000)) return;
    app.ui.setMapToggle("retro", true);
    glitch(260);
    say("256-COLOUR DIGITISED PALETTE · 1995 MODE");
    if (await beat(1900)) return;
    say("1 KM BATTLE GRID · 20 Hz DETERMINISTIC SIM · LIVE FEED: PILBARA");
    if (await beat(1200)) return;
  }

  return run().then(async () => {
    window.removeEventListener("pointerdown", onInput, true);
    window.removeEventListener("wheel", onInput, { capture: true });
    window.removeEventListener("keydown", onInput, true);
    clearInterval(capTimer);
    body.classList.remove("intro-fake");
    if (brand && brand.innerHTML !== brandHTML) brand.innerHTML = brandHTML;
    restoreLayers();
    hint.remove();
    glitch(420);
    await onBattle?.();
    cap.classList.remove("on");
    setTimeout(() => cap.remove(), 600);
  });
}
