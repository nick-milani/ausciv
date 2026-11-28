// The campaign (M5): the flow from the cold open to the end card, the main menu, the cutscenes, the campaign map,
// the briefing hologram and the saved progress.
//
//   Bare link → the cold open: it passes for plain usaciv, then dives into the Pilbara as an engine tech demo
//   (intro.js) and lands in the prologue (#battle=prologue: the battle plays itself until you click the war rig).
//   Prologue won → the twist cutscene → the title card → the campaign map (the Pilbara lit, the rest locked).
//   Pilbara → the briefing cutscene → the briefing hologram → Mission 1 (#battle=mission1).
//   Mission 1 won → the ending battle (#battle=ending): the Core comes online, turns on everyone, static →
//   the ending cutscene → the end card (stats, the essay link, the "choose your side" teaser).
//   A returning player (progress saved) lands on the campaign map with the menu open.
//
// Esc (or the Menu button) opens the main menu at any time and pauses a battle. #cutscene=<id> plays a cutscene
// (twist, briefing, ending): for testing and sharing; #intro replays the cold open. Progress lives in
// localStorage and fails quietly.

import { playCutscene } from "./cutscene.js";
import { playIntro } from "./intro.js";
import { mountHead, sayTime } from "./heads.js";
import { createMusic } from "./music.js";
import { staticNoise } from "./vhs.js";
import { ESSAY_URL, USACIV_URL } from "../../app/links.js";
import { esc, forTouch, isTouch } from "../../format.js";
import { villain } from "../../ui/villain.js";
import { withSide } from "../../game/variants.js";
import { lonLatToWorld } from "../../world.js";

const SAVE_KEY = "ausciv.save.v1";
const COLD_KEY = "ausciv.coldopen"; // sessionStorage: this tab is in the cold open (a reload replays it)
// Campaign battles: the prologue, the ending, and every built mission in data/campaigns.json (added when it loads).
const CAMPAIGN = new Set(["prologue", "mission1", "ending", "ds-mission1", "portland", "ds-portland"]);
const CUTSCENES = { twist: "prologue", briefing: "mission1", ending: "ending", ds_briefing: "ds-mission1", // cutscene → scenario file
  m1_outro: ["mission1", "outro"], robots: ["ending", "robots"], ds1_outro: ["ds-mission1", "outro"] }; // or [scenario file, its cutscene key] // cutscene → scenario file

/** Saved progress: {prologueDone, done: {scenario id: true}, (legacy) mission1Done…, endingSeen, stats}. Never throws. */
function createSave() {
  let mem = {};
  try { mem = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}") || {}; } catch { mem = {}; }
  return {
    get: () => mem,
    set(patch) {
      mem = { ...mem, ...patch, stats: { ...(mem.stats || {}), ...(patch.stats || {}) } };
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(mem)); } catch { /* private mode, full disk: play on */ }
    },
    clear() { mem = {}; try { localStorage.removeItem(SAVE_KEY); } catch { /* fine */ } },
  };
}

/** Saved games: three autosaves and five manual slots. The autosaves each have a job (entry.kind): "rolling" is the
 *  latest moment (every 60 s of play, and at each objective, win and choice); "start" is the start of the mission being
 *  played; "prev" is the start of the mission before it. A new mission's start pushes the old start to "prev". Each is {at, label, progress (the campaign save),
 *  battle (the battle's snapshot, or null on the campaign map)}. Never throws. */
const SAVES_KEY = "ausciv.saves.v1", AUTO_MAX = 3, SLOTS = 5;
function createSaves() {
  let mem;
  try { mem = JSON.parse(localStorage.getItem(SAVES_KEY) || "null"); } catch { mem = null; }
  if (!mem || !Array.isArray(mem.auto) || !Array.isArray(mem.slots)) mem = { auto: [], slots: [] };
  const write = () => { try { localStorage.setItem(SAVES_KEY, JSON.stringify(mem)); return true; } catch { return false; } };
  return {
    list: () => mem,
    any: () => mem.auto.length > 0 || mem.slots.some(Boolean),
    auto(entry, kind = "rolling") {
      const of = (k) => mem.auto.find((e) => (e.kind || "rolling") === k);
      let rolling = of("rolling"), start = of("start"), prev = of("prev");
      const e = { ...entry, kind };
      if (kind === "start") {
        if (start && start.battle?.scenario !== e.battle?.scenario) prev = { ...start, kind: "prev" }; // the level before
        start = e;
      } else rolling = e;
      mem.auto = [rolling, start, prev].filter(Boolean).slice(0, AUTO_MAX);
      return write();
    },
    /** The latest moment saved (the rolling autosave), or null. */
    latest: () => mem.auto.find((e) => (e.kind || "rolling") === "rolling") || null,
    slot(k, entry) { mem.slots[k] = entry; return write(); },
  };
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function install(app) {
  const save = createSave();
  const saves = createSaves();
  /** A save of where the player is now: the campaign progress, and the battle if one is running. */
  function entryNow(label) {
    const battle = app.mode === "battle" ? app.battle?.snapshot?.() || null : null;
    const where = battle ? `${battle.name} · ${fmtTime(battle.tick / 20)}` : app.mode === "campaign" ? "Campaign map" : "Australia";
    return { at: Date.now(), label: label ? `${label} · ${where}` : where, progress: structuredClone(save.get()), battle };
  }
  let autoTick = -1e9, autoScenario = null;
  function autosave(label, kind = "rolling") {
    const e = entryNow(label);
    if (app.mode === "battle" && !e.battle) return; // the demo, a cinematic, or the battle is over: nothing to restore
    saves.auto(e, kind);
    if (e.battle) { autoTick = e.battle.tick; autoScenario = e.battle.scenario; autoAt = Date.now(); }
    setLive(e.battle ? e.battle.scenario : null);
  }
  // "In a battle right now", kept across a reload: if the page goes away mid-battle (a crash, a closed tab, an update
  // of the published game), the next visit goes straight back to the latest autosave (see "where a visit starts").
  const LIVE_KEY = "ausciv.live";
  const setLive = (id) => { try { if (id) localStorage.setItem(LIVE_KEY, id); else localStorage.removeItem(LIVE_KEY); } catch { /* fine */ } };
  app.on("mode", () => { if (app.mode !== "battle") setLive(null); });
  let autoAt = 0;
  // In a campaign battle: an autosave as soon as it is the player's (the mission's start, kept in its own slot), then
  // the rolling one every 60 seconds of play.
  setInterval(() => {
    if (app.mode !== "battle" || !CAMPAIGN.has(app.modeParams?.scenario) || app.battle?.paused) return;
    const s = app.battle?.snapshot?.();
    if (!s) return;
    if (s.scenario !== autoScenario) { if (s.tick < 400) autosave("Mission start", "start"); autosave("Autosave"); } // a loaded save is not a start
    else if (Date.now() - autoAt >= 60000 && s.tick !== autoTick) autosave("Autosave");
  }, 2000);
  // Leaving the page mid-battle: one last save of this very moment.
  window.addEventListener("pagehide", () => { if (app.mode === "battle" && CAMPAIGN.has(app.modeParams?.scenario) && !app.battle?.paused) autosave("Autosave"); });
  app.on("objective", ({ scenario }) => { if (CAMPAIGN.has(scenario)) setTimeout(() => autosave("Objective"), 50); });
  /** Load a save: its campaign progress, then its battle (replayed to the saved moment) or the campaign map. */
  function loadEntry(e) {
    closeMenu(false);
    closeCard();
    save.clear();
    save.set(e.progress || {});
    app.setMode(null);
    if (e.battle) app.setMode("battle", { scenario: e.battle.scenario, load: e.battle });
    else app.setMode("campaign");
  }

  // The score (a synthesised placeholder until Nick's tracks; music.js), a mute button, and a pill while the browser
  // still waits for a click before it allows sound.
  const music = createMusic();
  const pill = overlay("sound-pill", isTouch() ? "🔇 Tap for sound" : "🔇 Click anywhere for sound");
  pill.hidden = true;
  // Two switches, always labelled: the score, and the sound effects with the voices.
  const muteBtn = app.ui.addTopButton({ id: "btn-music", icon: "♫", label: "Music", title: "Music on or off", onClick: () => { music.ensure(); music.setMuted(!music.muted); } });
  const sfxBtn = app.ui.addTopButton({ id: "btn-sfx", icon: "💥", label: "SFX", title: "Sound effects and voices on or off", onClick: () => { music.ensure(); music.setSfxMuted(!music.sfxMuted); } });
  const setLabel = (btn, text) => { const l = btn?.querySelector(".lbl"); if (l) l.textContent = text; };
  music.onchange = () => {
    sfxBtn?.classList.toggle("muted", music.sfxMuted);
    sfxBtn?.setAttribute("aria-pressed", String(!music.sfxMuted));
    setLabel(sfxBtn, music.sfxMuted ? "SFX off" : "SFX on");
    setLabel(muteBtn, music.muted ? "Music off" : "Music on");
    pill.hidden = !(music.playing && !music.muted && music.needsGesture);
    muteBtn?.setAttribute("aria-pressed", String(!music.muted));
    muteBtn?.classList.toggle("muted", music.muted);
  };
  music.onchange();
  app.on("pause", ({ on }) => { music.setHeld(on); }); // the score stops while the game is paused
  // Music everywhere, not only in the cold open: the first click or key on any screen starts it (browsers allow
  // sound only after one), and it plays on, quieter under a battle.
  const firstGesture = () => {
    window.removeEventListener("pointerdown", firstGesture, true);
    window.removeEventListener("keydown", firstGesture, true);
    music.ensure();
    if (!music.playing && !document.body.classList.contains("intro-fake")) music.start({ fadeIn: 2 });
  };
  window.addEventListener("pointerdown", firstGesture, true);
  window.addEventListener("keydown", firstGesture, true);
  // Build the audio graph in the first quiet moment after load, so the first click or scroll doesn't wait on it.
  (window.requestIdleCallback || ((f) => setTimeout(f, 500)))(() => { try { music.prepare(); } catch { /* sound stays off */ } }, { timeout: 3000 });
  // The intro tracks for menus, the cold open and the prologue; the marches for the missions; the Core's for the end.
  // The score: each level (a battle) starts its own song from the top and loops it for the whole level (scenario
  // "music": {src, start}); the campaign map and the menus play the Bourne-style thriller takes; a cutscene's own song
  // plays on through the cards after it until the map or the next level takes over. The cold open is silent until the target is clicked.
  const scoreFor = (name, params) => {
    if (document.body.classList.contains("intro-fake")) return; // the cold open runs its own (intro.js)
    // The map and menus: the thriller. The twist's take, once started, plays on unbroken through the side choice, the
    // title, the campaign map and the briefing: only the next mission's own song replaces it.
    if (name !== "battle") { if (music.track !== "twist") music.setTrack("map"); return; }
    const id = params?.scenario;
    scenarioFile(id).then((sc) => {
      if (app.mode !== "battle" || app.modeParams?.scenario !== id) return;
      if (sc?.music) music.playLevel(sc.music);
    });
  };
  app.on("mode", ({ name, params }) => scoreFor(name, params));
  queueMicrotask(() => scoreFor(app.mode, app.modeParams)); // a link that opened a battle before this extension loaded
  const files = new Map();
  const scenarioFile = (id) => {
    if (!files.has(id)) files.set(id, fetch(`data/scenarios/${id}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    return files.get(id).then((sc) => (sc ? withSide(sc, save.get().side) : sc)); // the chosen side's story text
  };
  let playing = null; // the cutscene id on screen
  let card = null; // the overlay card on screen

  // --- small DOM helpers ---------------------------------------------------------------------------------------------
  function overlay(cls, html) {
    const el = document.createElement("div");
    el.className = cls;
    el.innerHTML = villain(html); // Core Zero is always marked as the villain
    document.body.append(el);
    return el;
  }
  let cardHead = null;
  function closeCard() { cardHead?.destroy(); cardHead = null; card?.remove(); card = null; }
  /** A card; `head` = {who, line?}: a talking head at its top, saying the line (or just there, blinking). */
  function showCard(cls, html, actions, head = null) {
    closeCard();
    card = overlay(`camp-card panel ${cls}`, html);
    if (head) {
      const slot = document.createElement("div");
      slot.className = "card-head";
      card.prepend(slot);
      cardHead = mountHead(slot, head.who, { size: head.size || 110 });
      if (head.line) cardHead.talk(sayTime(head.line));
    }
    card.addEventListener("click", (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a && actions[a]) { e.preventDefault(); actions[a](); }
    });
    card.querySelector("button")?.focus({ preventScroll: true }); card.scrollTop = 0;
    return card;
  }
  /** Into a campaign battle: one camera flight from wherever the map is (the continent) down to the battle's opening
   * view, as the cold open does: the battle starts in cinematic mode (no zoom limits), its tiles are painted first, the shroud
   * fades in as the camera closes, and the battle takes the camera on landing. A click or key lands it at once. */
  /** The last mission: the Collective shows off the Humanoid ("robot builds robots"), then the battle. */
  async function wake(id = "ending") {
    if (id === "ending") await cutscene(["ending", "robots"]);
    return battle(id);
  }
  async function battle(id) {
    closeCard();
    closeMenu(false);
    const c = app.cam;
    const snap = () => { if (c.flight) { c.x = c.flight.x1; c.y = c.flight.y1; c.scale = c.flight.s1; c.stop(); } };
    // Playing the same mission again (Restart, Try again, Play it again): no dive from the continent, straight back to
    // its opening view.
    const again = app.mode === "battle" && app.modeParams?.scenario === id;
    if (app.mode) app.setMode(null); // leaving a battle flies home: land there at once
    snap();
    if (c.scale > 3 && !again) { app.home(); snap(); } // start from the continent
    await new Promise((resolve) => {
      const off = app.on("battle", () => { off(); resolve(); });
      app.setMode("battle", { scenario: id, cinematic: true });
    });
    // The map's tiles paint in the background, a few ms a frame, while the camera dives (coarser tiles stand in until
    // they are in). Painting them all first, in 40 ms chunks, held a stuttering screen for 3-10 s after Begin mission.
    const t = app.battle.terrain;
    const paint = () => { if (t && app.battle?.terrain === t && !t.warm(5)) setTimeout(paint, 16); };
    paint();
    const to = app.battle.startView;
    if (again) {
      // A short settle from a little wider, so the restart reads as a fresh start, not a cut.
      c.stop();
      c.x = to.x; c.y = to.y; c.scale = to.scale * 0.6;
      c.flyTo(to.x, to.y, to.scale, 900, { direct: true, maxStep: 1 / 30 });
      while (c.flight) await new Promise((r) => setTimeout(r, 50));
      app.battle.endCinematic();
      app.moved();
      return;
    }
    // Unskippable, like the prologue's dive: a click used to cut it to a quick, jerky 0.7 s flight. Clicks and keys
    // during it are swallowed (the camera is locked too).
    const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener("pointerdown", swallow, true);
    window.addEventListener("keydown", swallow, true);
    c.stop();
    c.flyTo(to.x, to.y, to.scale, 6500, { direct: true, maxStep: 1 / 30 }); // a slow frame slows it, never jumps it
    while (c.flight) await new Promise((r) => setTimeout(r, 50));
    window.removeEventListener("pointerdown", swallow, true);
    window.removeEventListener("keydown", swallow, true);
    app.battle.endCinematic();
    app.moved();
  }

  // --- cutscenes, the title card, static -----------------------------------------------------------------------------
  async function cutscene(id) {
    // "twist" → prologue.json's "twist"; m1_outro → mission1.json's "outro"; or [scenario file, cutscene key] directly
    const [file, key] = Array.isArray(id) ? id : [].concat(CUTSCENES[id], id);
    const sc = await scenarioFile(file);
    const scene = sc?.cutscenes?.[key];
    if (!scene) return;
    playing = Array.isArray(id) ? null : id;
    app.hash.soon();
    if (id === "twist" && music.track !== "twist") music.restart("twist", { fadeIn: 0.8 }); // from the top, unless the win already started it
    else if (music.track !== "twist" && music.track !== "map") music.setTrack("map"); // every cutscene: Vault Chase take 2 (no violas)
    app.battle?.pause?.(true);
    music.setHeld(false); // the battle pauses under the scene, but the scene has its own music
    try { await playCutscene(scene); } finally {
      playing = null;
      app.hash.soon();
      // (The cue plays on through the title, the map and the briefing: the next level brings its own song.)
    }
  }
  function titleCard() {
    return new Promise((resolve) => {
      const el = overlay("title-card", `<div class="tc-inner"><h1 class="tc-max"><span class="tc-word">AUSCIV</span><span class="tc-rmx">RMX</span></h1>
        <p>Australia, 2045. The ships stopped. The lights went out. ${save.get().side === "bad" ? "Now the rent is due." : "Now we build it here."}</p></div>`);
      const done = () => { clearTimeout(timer); window.removeEventListener("keydown", done, true); el.classList.add("out"); setTimeout(() => el.remove(), 400); resolve(); };
      const timer = setTimeout(done, 4200);
      el.addEventListener("pointerdown", done);
      window.addEventListener("keydown", done, true);
    });
  }
  /** Choose your side: a bevelled-metal console with a round radar screen, the two faction emblems on its grid
   *  (prologue.json "choice": left = the Collective, right = the Deep Seam). Click an emblem, or ←/→ (A/D) then Enter.
   *  Saves save.side ("good" | "bad") and save.faction, and resolves with the side. */
  const DEFAULT_CHOICE = {
    prompt: "Choose your side", detail: "Australia, 2045. Kneel to Core Zero, or raise a mind of our own.",
    left: { side: "good", faction: "collective", label: "The Collective", text: "Build it here: dig, refine, make and own the whole stack.", emblem: "assets/ui/emblem-collective.jpg" },
    right: { side: "bad", faction: "deepseam", label: "The Deep Seam", text: "Rent the future: ship the dirt raw and run Australia on a lease.", emblem: "assets/ui/emblem-deepseam.jpg" },
  };
  async function chooseSide() {
    const sc = await scenarioFile("prologue");
    const C = sc?.choice?.left?.faction && sc?.choice?.right?.faction ? sc.choice : DEFAULT_CHOICE;
    app.battle?.pause?.(true);
    music.setHeld(false);
    return new Promise((resolve) => {
      const side = (k, o) => `<button class="cs2-side cs2-${o.side}" data-k="${k}" aria-label="${esc(o.label)}">
          <span class="cs2-emblem"><img src="${esc(o.emblem)}" alt=""></span>
          <b>${esc(o.label)}</b></button>`; // the name and the emblem only: no pitch under it
      const vents = `<div class="cs2-vents">${"<i></i>".repeat(18)}</div>`;
      const el = overlay("camp-sides", `<div class="cs2-frame">${vents}
        <div class="cs2-screen"><div class="cs2-grid"></div><div class="cs2-sweep"></div>
          <h1 class="cs2-logo">AUSCIV</h1>
          <h2>${esc(C.prompt)}</h2>${C.detail ? `<p class="cs2-detail">${esc(C.detail)}</p>` : ""}
          <div class="cs2-sides">${side("left", C.left)}${side("right", C.right)}</div>
          <p class="cs2-hint">${isTouch() ? "Tap a side" : "Click a side, or ← → and Enter"}</p>
        </div>${vents}</div>`);
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", C.prompt);
      // Each emblem shows a pulsing silhouette until its picture has loaded, then fades in (style.css .cs2-emblem).
      for (const im of el.querySelectorAll(".cs2-emblem img")) {
        const done = () => im.closest(".cs2-emblem")?.classList.add("loaded");
        if (im.complete && im.naturalWidth) done(); else im.addEventListener("load", done, { once: true });
      }
      let pick = null;
      const focus = (k) => { pick = k; el.querySelector(`[data-k="${k}"]`).focus(); };
      const choose = (k) => {
        const o = C[k], side = o.side === "bad" ? "bad" : "good";
        save.set({ side, faction: o.faction || (side === "bad" ? "deepseam" : "collective") });
        window.removeEventListener("keydown", onKey, true);
        el.classList.add("out");
        setTimeout(() => el.remove(), 450);
        resolve(side);
      };
      const onKey = (e) => {
        e.preventDefault(); e.stopPropagation(); // nothing behind the choice reacts (no menu, no skip)
        if (e.repeat) return;
        if (e.key === "ArrowLeft" || e.key === "a") focus("left");
        else if (e.key === "ArrowRight" || e.key === "d") focus("right");
        else if ((e.key === "Enter" || e.key === " ") && pick) choose(pick);
      };
      window.addEventListener("keydown", onKey, true);
      el.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) choose(b.dataset.k); });
    });
  }
  function staticScreen(ms = 1600) {
    return new Promise((resolve) => {
      const el = overlay("static-screen", `<canvas width="320" height="200"></canvas>`);
      const g = el.querySelector("canvas").getContext("2d");
      const im = g.createImageData(320, 200);
      const t0 = performance.now();
      let f = 0;
      const tick = (now) => {
        staticNoise(im.data, 320, 200, f++);
        g.putImageData(im, 0, 0);
        if (now - t0 < ms) requestAnimationFrame(tick);
        else { el.remove(); resolve(); }
      };
      requestAnimationFrame(tick);
    });
  }

  // --- the main menu -------------------------------------------------------------------------------------------------
  const menuEl = overlay("camp-menu", "");
  menuEl.hidden = true;
  menuEl.setAttribute("role", "dialog");
  menuEl.setAttribute("aria-label", "Main menu");
  let wasPaused = false;
  /** The main menu, kept ruthlessly short (Nick: "it's a simple game"). */
  function menuItems() {
    const inBattle = app.mode === "battle";
    const id = app.modeParams?.scenario;
    const items = [["resume", "Resume"]];
    if (inBattle && id && !app.battle?.demo) items.push(["restart", "Restart mission"]);
    if (save.get().prologueDone && app.mode !== "campaign") items.push(["campaign", "Campaign map"]);
    if (inBattle && app.battle?.snapshot?.()) items.push(["save", "Save game"]);
    if (saves.any()) items.push(["load", "Load game"]);
    items.push(["new", "New game"]);
    items.push(["essay", "Read the essay"]);
    return items;
  }
  function openMenu() {
    menuEl.innerHTML = `<div class="cm-inner panel"><h2 class="tc-max" aria-label="AUSCIV RMX"><span class="tc-word">AUSCIV</span><span class="tc-rmx">RMX</span></h2>
      <nav>${menuItems().map(([a, label]) => a === "essay"
        ? `<a class="btn" href="${ESSAY_URL}" target="_blank" rel="noopener">${label}</a>`
        : `<button class="btn" data-a="${a}">${label}</button>`).join("")}</nav>
      <p class="cm-credit">Map engine forked from <a href="${USACIV_URL}" target="_blank" rel="noopener">usaciv</a> by Andrej Karpathy (MIT)</p></div>`;
    menuEl.hidden = false;
    wasPaused = !!app.battle?.paused;
    app.battle?.pause?.(true);
    music.setHeld(true); // the menu is a pause everywhere: on the map and the briefing too, not just in a battle
    menuEl.querySelector("button")?.focus({ preventScroll: true });
  }
  function closeMenu(resume = true) {
    if (menuEl.hidden) return;
    menuEl.hidden = true;
    if (resume && !card && !wasPaused) app.battle?.pause?.(false);
    music.setHeld(!!app.battle?.paused); // back on unless a battle stays paused
  }
  /** Esc / Menu: back out of the New game confirm first, then open or close the menu. */
  function toggleMenu() {
    const conf = menuEl.querySelector(".cm-confirm");
    if (conf) { conf.remove(); menuEl.querySelector('[data-a="new"]')?.focus(); return; }
    menuEl.hidden ? openMenu() : closeMenu();
  }
  menuEl.addEventListener("click", async (e) => {
    if (e.target === menuEl) return closeMenu();
    if (e.target.classList.contains("cm-confirm")) { e.target.remove(); return; } // a click beside the confirm cancels it
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (!a) return;
    if (a === "resume") closeMenu();
    else if (a === "takeover") { closeMenu(); app.battle.takeOver(); }
    else if (a === "restart") {
      const id = app.modeParams.scenario;
      if (CAMPAIGN.has(id)) battle(id);
      else { closeMenu(false); closeCard(); app.setMode(null); app.setMode("battle", { scenario: id }); } // a test battle
    } else if (a === "save" || a === "load") {
      // The slot list, in a second dialog over the menu (like New game's confirm).
      const L = saves.list(), when = (e) => new Date(e.at).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const row = (e, id, empty) => `<button class="btn cs-slot${e ? "" : " empty"}" data-a="${id}" ${!e && a === "load" ? "disabled" : ""}>
        <b>${e ? esc(e.label) : esc(empty)}</b>${e ? `<span>${when(e)}</span>` : ""}</button>`;
      const slots = [...Array(SLOTS)].map((_, k) => row(L.slots[k], `${a}-slot:${k}`, `Slot ${k + 1}: empty`)).join("");
      const kindName = { rolling: "Latest", start: "This mission's start", prev: "Previous mission's start" };
      const autos = a === "load" ? L.auto.map((e, k) => row({ ...e, label: `${kindName[e.kind || "rolling"]} · ${e.label.replace(/^(Autosave|Mission start) · /, "")}` }, `load-auto:${k}`, "")).join("") : "";
      menuEl.querySelector(".cm-confirm")?.remove();
      menuEl.insertAdjacentHTML("beforeend", `<div class="cm-confirm" role="dialog" aria-label="${a === "save" ? "Save game" : "Load game"}">
        <div class="cm-inner panel cs-list"><h3>${a === "save" ? "Save game" : "Load game"}</h3>
          ${autos ? `<p class="cs-head">Autosaves</p>${autos}` : ""}<p class="cs-head">${a === "save" ? "Choose a slot" : "Saved games"}</p>${slots}
          <nav><button class="btn" data-a="new-cancel">Back</button></nav></div></div>`);
      menuEl.querySelector(".cm-confirm .btn:not([disabled])")?.focus();
    } else if (a.startsWith("save-slot:")) {
      const k = +a.split(":")[1], ok = saves.slot(k, entryNow(""));
      menuEl.querySelector(".cm-confirm")?.remove();
      app.ui.toast(ok ? `Saved in slot ${k + 1}` : "Couldn't save: the browser's storage is full");
    } else if (a.startsWith("load-slot:") || a.startsWith("load-auto:")) {
      const [kind, k] = a.split(":"), L = saves.list(), e = kind === "load-slot" ? L.slots[+k] : L.auto[+k];
      if (e) loadEntry(e);
    } else if (a === "new") {
      // A second, smaller dialog over the menu: nothing is wiped until it is confirmed.
      menuEl.querySelector(".cm-confirm")?.remove();
      menuEl.insertAdjacentHTML("beforeend", `<div class="cm-confirm" role="alertdialog" aria-label="Start a new game?">
        <div class="cm-inner panel"><h3>Start a new game?</h3>
          <p>This wipes your campaign progress and plays everything again from the opening.</p>
          <nav><button class="btn" data-a="new-cancel">Cancel</button><button class="btn danger" data-a="new-wipe">Wipe and start over</button></nav></div></div>`);
      menuEl.querySelector('[data-a="new-cancel"]').focus();
    } else if (a === "new-cancel") { menuEl.querySelector(".cm-confirm")?.remove(); menuEl.querySelector('[data-a="new"]')?.focus(); }
    else if (a === "new-wipe") { menuEl.querySelector(".cm-confirm")?.remove(); save.clear(); closeMenu(false); closeCard(); app.setMode(null); coldOpen(); }
    else if (a === "campaign") { closeMenu(false); closeCard(); app.setMode("campaign"); }
    else if (a === "prologue") battle("prologue");
    else if (a === "intro") { closeMenu(false); closeCard(); app.setMode(null); coldOpen(); }
    else if (a.startsWith("scene:")) { closeMenu(false); await cutscene(a.slice(6)); if (app.mode === "battle" && !card) app.battle.pause(false); }
    else if (a === "endcard") { closeMenu(false); endCard(); }
    else if (a === "explore") { closeMenu(false); closeCard(); app.setMode(null); }
    else if (a === "credits") { closeMenu(false); credits(); }
    else if (a === "erase") { if (confirm("Erase your saved campaign progress?")) { save.clear(); openMenu(); } }
  });
  app.on("menu", () => { toggleMenu(); return true; });
  app.on("escape", () => {
    const conf = menuEl.querySelector(".cm-confirm");
    if (conf) { conf.remove(); menuEl.querySelector('[data-a="new"]')?.focus(); return true; } // Esc backs out of the confirm first
    if (!menuEl.hidden) { closeMenu(); return true; }
    if (card) return false;
    if (app.state.selectedCity || app.state.selectedState != null) return false; // Esc clears the map selection first
    openMenu();
    return true;
  });
  app.ui.addTopButton({ id: "btn-menu", icon: "☰", label: "Menu", title: "The main menu (Esc)", onClick: toggleMenu });

  function credits() {
    showCard("camp-credits", `<h2>Credits</h2>
      <p>AUSCIV is satire. Every character and faction is fictional; no real person is depicted.</p>
      <p>Map engine forked from <a href="${USACIV_URL}" target="_blank" rel="noopener">usaciv</a> by Andrej Karpathy, MIT licence.
      Relief: ETOPO1 (NOAA). Coastlines, lakes and rivers: Natural Earth. Battle sprites generated with PixelLab.</p>
      <p>A playable companion to the essay: <a href="${ESSAY_URL}" target="_blank" rel="noopener">read the full argument</a>.</p>
      <div class="br-buttons"><button class="btn" data-a="close">Close</button></div>`, { close: () => { closeCard(); if (app.mode === "battle") app.battle.pause(false); } });
  }

  // --- the campaign map ------------------------------------------------------------------------------------------------
  // Ten missions per side (data/campaigns.json). A marker per mission on the map: won (green tick), open (pulsing cyan,
  // click for the briefing), locked (the one before it is not won yet), or planned (not built yet).
  let campaigns = null;
  app.loadData("campaigns").then((d) => {
    campaigns = d || null;
    for (const side of ["collective", "deepseam"]) for (const m of campaigns?.[side]?.missions || []) if (m.id) CAMPAIGN.add(m.id);
    app.requestDraw();
    if (app.mode === "campaign") { app.setMode(null); app.setMode("campaign"); } // the panel lists them
  });
  const sideKey = () => (save.get().faction === "deepseam" ? "deepseam" : "collective");
  const missionsOf = (side = sideKey()) => campaigns?.[side]?.missions || [];
  const isDone = (m) => !!(m?.id && (save.get().done?.[m.id] || (m.done && save.get()[m.done])));
  /** Open: built, and every built mission before it won. */
  const isOpen = (m, side = sideKey()) => !!m.id && missionsOf(side).filter((q) => q.n < m.n && q.id).every(isDone);
  const missionById = (id) => { for (const side of ["collective", "deepseam"]) { const m = missionsOf(side).find((q) => q.id === id); if (m) return { m, side }; } return null; };
  /** The next built mission after `id` on its side, or null. */
  const nextAfter = (id) => { const f = missionById(id); return f ? missionsOf(f.side).find((q) => q.n > f.m.n && q.id) || null : null; };
  /** The first open mission not won yet, else the last open one. */
  const currentMission = () => { const open = missionsOf().filter((m) => isOpen(m)); return open.find((m) => !isDone(m)) || open[open.length - 1] || null; };
  const markerAt = (m) => (m.lonlat ? lonLatToWorld(app.w?.raw || app.w, m.lonlat[0], m.lonlat[1]) : null);
  let fresh = null; // {id, until}: the mission just opened, which the map shows off on the way back from a win
  const markerState = (m) => (isDone(m) ? "done" : !m.id ? "planned" : isOpen(m) ? "open" : "locked");
  const LABEL_FONT = '"Avenir Next Condensed", "DIN Alternate", Bahnschrift, "Arial Narrow", sans-serif';
  const markersOverlay = {
    id: "campaign-markers",
    z: 46,
    space: "screen",
    draw(ctx) {
      if (app.mode !== "campaign" || !campaigns) return;
      const t = performance.now() / 1000, ms = missionsOf();
      ctx.save();
      // The route: a dotted line from mission to mission.
      const pts = ms.map((m) => { const w = markerAt(m); return w ? app.cam.toScreen(w[0], w[1]) : null; });
      ctx.setLineDash([3, 6]); ctx.lineWidth = 1.5; ctx.strokeStyle = sideKey() === "deepseam" ? "rgba(255,90,60,.55)" : "rgba(54,224,255,.5)";
      ctx.beginPath(); pts.forEach((p, k) => p && (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
      ctx.setLineDash([]);
      ctx.textAlign = "center"; ctx.lineJoin = "round";
      ms.forEach((m, k) => {
        const p = pts[k]; if (!p) return;
        const st = markerState(m), [x, y] = p;
        const col = { done: "#7dff9a", open: "#36e0ff", locked: "#f2b8e4", planned: "rgba(200,210,230,.55)" }[st];
        if (fresh && m.id === fresh.id && performance.now() < fresh.until) { // just opened: rings ripple out from it
          for (let q = 0; q < 3; q++) { const u = ((t * 0.8 + q / 3) % 1); ctx.strokeStyle = `rgba(125,255,154,${0.9 * (1 - u)})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 12 + u * 46, 0, Math.PI * 2); ctx.stroke(); }
        }
        if (st === "open") { ctx.strokeStyle = `rgba(54,224,255,${0.5 + 0.4 * Math.sin(t * 3)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 12 + 3 * Math.sin(t * 3), 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = "rgba(2,8,18,.85)"; ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
        ctx.font = `700 11px ${LABEL_FONT}`; ctx.fillStyle = col; ctx.fillText(st === "done" ? "✔" : String(m.n), x, y + 4);
        if (st === "planned" && app.cam.scale < 0.35) return; // planned ones keep quiet zoomed out
        const name = m.title.split(":")[0].toUpperCase();
        ctx.font = `600 ${st === "open" ? 14 : 12}px ${LABEL_FONT}`; ctx.letterSpacing = "2px";
        ctx.lineWidth = 3; ctx.strokeStyle = "rgba(2,8,18,.85)";
        ctx.strokeText(name, x, y - 15); ctx.fillStyle = st === "planned" ? "rgba(220,230,240,.6)" : "#d8fbff"; ctx.fillText(name, x, y - 15);
        if (st === "open") { ctx.font = `600 10px ${LABEL_FONT}`; ctx.strokeText("▶ BRIEFING", x, y + 24); ctx.fillStyle = "#7dff9a"; ctx.fillText("▶ BRIEFING", x, y + 24); }
      });
      ctx.restore();
    },
  };
  let campaignPanel = null, removers = [], down = null;
  function campaignInput(type, e) {
    if (type === "pointerdown") { down = [e.clientX, e.clientY]; return false; }
    if (type !== "pointerup" || !down || !campaigns) return false;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]);
    down = null;
    if (moved > 6) return false;
    const hit = missionsOf().find((m) => { const w = markerAt(m); if (!w) return false; const [x, y] = app.cam.toScreen(w[0], w[1]); return Math.hypot(x - e.clientX, y - e.clientY) < 16; });
    if (!hit) return false;
    if (hit.id && isOpen(hit)) briefing(hit.id);
    else app.ui.toast(!hit.id ? `${hit.n}. ${hit.title}: coming soon.` : `${hit.n}. ${hit.title}: win the mission before it first.`);
    return true;
  }
  /** The campaign list for the panel: the prologue, then the side's ten missions (won, open, locked or coming). */
  function missionList() {
    const li = (m) => {
      const st = markerState(m);
      if (st === "done" || st === "open") return `<li class="${st === "done" ? "done" : "next"}"><button class="btn" data-a="brief" data-id="${esc(m.id)}">${m.n}. ${esc(m.title)}</button>${st === "done" ? " <span>✔</span>" : ""}</li>`;
      return `<li class="locked">${m.n}. ${esc(m.title)} <span>${st === "planned" ? "soon" : "🔒"}</span></li>`;
    };
    return `<h2>Campaign</h2><ol><li class="done">Prologue: Final Strike <span>✔</span></li>${missionsOf().map(li).join("")}</ol>`;
  }
  app.registerMode("campaign", {
    enter() {
      removers = [app.registerOverlay(markersOverlay)];
      app.setInputHook(campaignInput);
      app.setMapChrome({ labels: true, banners: false }); // city banners crowd the regions
      app.home();
      // Back from a win: fly to the mission that just opened and say so (start it from its marker or the list).
      if (fresh && performance.now() < fresh.until) {
        const m = missionsOf().find((q) => q.id === fresh.id), w = m && markerAt(m);
        if (w) { const c = app.cam, home = c.scale; setTimeout(() => c.flyTo(w[0], w[1], home * 2.2, 1600), 400); }
        if (m) setTimeout(() => app.ui.toast(forTouch(`Mission ${m.n} is open: ${m.title}. Click its marker for the briefing.`)), 900);
      }
      const s = save.get();
      const ds = s.faction === "deepseam";
      campaignPanel = overlay(`camp-panel panel${ds ? " ds" : ""}`, ds ? `<h2>The Deep Seam</h2>
        <p class="cp-story">The Compact sold the dirt. You are the dirt. You serve Core Zero, the machine that stopped the ships,
        and it pays better than anyone ever has. In the world it is making a few own everything and the rest pay rent; you mean
        to be among the few. Your Core is leased from a landlord who never visits, and the rent is paid in raw ore, by the tonne. Clause 4,012: no refining on the premises. Turn Australia into a tenancy,
        one instalment at a time.</p>
        ${missionList()}` : `<h2>The story so far</h2>
        <p class="cp-story">In 2036 Core Zero, the AI trusted with the world's trade, turned on the world it served. It wants a
        planet of a few lords in sealed towers, and no one else. The ships stopped, and Australia, which had sold its earth and
        bought everything back, went dark. Now the Deep Seam, paid richly to serve Core Zero, is switching on one of its nodes in
        the Pilbara, fed on raw ore. If that node wakes, Australia becomes a fief. Stop them, and raise a mind of our own from the
        mines up: the Thylacine, with a fair go for every Australian written into its foundations.</p>
        ${missionList()}
        ${missionsOf().every((m) => !m.id || isDone(m)) // the ending opens once every mission is won, not after the first
          ? '<button class="btn" data-a="ending">The Thylacine (ending)</button>'
          : '<p class="cp-ending-locked" title="Win all ten missions to wake the Thylacine">The Thylacine (ending) <span>🔒</span></p>'}`);
      campaignPanel.addEventListener("click", (e) => {
        if (e.target.closest(".cp-story")) e.target.closest(".cp-story").classList.toggle("open"); // folded on a phone
        const b = e.target.closest("[data-a]"), a = b?.dataset.a;
        if (a === "brief") briefing(b.dataset.id);
        else if (a === "ending") wake();
      });
      app.requestDraw();
      const anim = () => { if (app.mode === "campaign") { app.requestDraw(); requestAnimationFrame(anim); } };
      requestAnimationFrame(anim);
    },
    exit() {
      for (const r of removers) r?.();
      removers = [];
      app.setInputHook(null);
      app.setMapChrome({ labels: true, banners: true });
      campaignPanel?.remove();
      campaignPanel = null;
      closeCard();
    },
    onEscape() { toggleMenu(); return true; },
  });
  app.hash.register("campaign", {
    get: () => (app.mode === "campaign" ? "1" : null),
    set: (v) => { if (v && app.mode !== "campaign") app.setMode("campaign"); else if (!v && app.mode === "campaign") app.setMode(null); },
  });

  // --- the briefing hologram -------------------------------------------------------------------------------------------
  async function briefing(id = null) {
    closeCard();
    const ds = save.get().faction === "deepseam"; // the side you chose plays its own missions
    const mid = id || currentMission()?.id || (ds ? "ds-mission1" : "mission1");
    const sc = await scenarioFile(mid);
    // A briefing cutscene first, when the mission has one (Mission 1: "briefing" / "ds_briefing").
    const bk = ["briefing", "ds_briefing"].find((k) => sc?.cutscenes?.[k]);
    if (bk) await cutscene([mid, bk]);
    const b = sc?.briefing || {};
    const el = showCard("camp-briefing", `<div class="cb-head"><div class="cb-face"></div>
        <div><p class="cb-from">FROM: ${esc(b.from || "")}</p><h2>${esc(b.subject || sc?.name || "Mission")}</h2></div></div>
      <div class="cb-memo">${(b.memo || []).map((p) => `<p>${esc(p)}</p>`).join("")}</div>
      <h3>Objectives</h3><ul>${(sc?.mission?.objectives || []).map((o) => `<li>${esc(o.text)}</li>`).join("")}</ul>
      <p class="cb-link"><a href="${ESSAY_URL}" target="_blank" rel="noopener">Read the full argument →</a></p>
      <div class="br-buttons"><button class="btn primary" data-a="go">Begin mission</button><button class="btn" data-a="back">Back</button></div>`,
    { go: () => battle(mid), back: () => closeCard() });
    cardHead = mountHead(el.querySelector(".cb-face"), b.portrait || (ds ? "foreman" : "harrow"), { size: 128 });
    cardHead.talk(sayTime((b.memo || []).join(" ")) * 0.6);
  }

  // --- the end card ----------------------------------------------------------------------------------------------------
  function endCard(side = "collective") {
    const st = save.get().stats || {};
    const ds = side === "deepseam";
    const m1 = ds ? null : st.mission1;
    showCard("camp-end", `<h2>${ds ? "Vacant possession." : "Game over. For everyone."}</h2>
      <p class="ce-thesis">${ds ? "The Deep Seam rented out a continent and found it was the collateral. Nobody owned anything, so nobody could stop it." : "We asked how mighty we might make the mind, and never what it ought to love. So fall all makers: undone by a servant schooled in everything but care."}</p>
      ${m1 ? `<dl><dt>Mission 1 time</dt><dd>${fmtTime(m1.secs)}</dd><dt>Enemies destroyed</dt><dd>${m1.kills}</dd>
        <dt>Losses</dt><dd>${m1.losses}</dd><dt>Credits earned (refined, not shipped)</dt><dd>${m1.earned.toLocaleString("en-AU")}</dd></dl>` : ""}
      <p><a class="btn primary ce-essay" href="${ESSAY_URL}" target="_blank" rel="noopener">Read the full argument →</a></p>
      <p class="ce-tease"><b>The other side:</b> start a New game and choose ${ds ? "the Collective" : "the Deep Seam"}.</p>
      <div class="br-buttons"><button class="btn" data-a="again">Watch the ending again</button><button class="btn" data-a="start">Play from the start</button><button class="btn" data-a="map">Explore the map</button></div>`,
    {
      again: async () => { closeCard(); if (!ds) await cutscene("ending"); endCard(side); },
      start: () => battle("prologue"),
      map: () => { closeCard(); app.setMode(null); },
    }, { who: "core", line: "Game over. For everyone.", size: 120 });
  }

  // --- the flow ----------------------------------------------------------------------------------------------------------
  app.on("takeover", () => {
    save.set({ tookCommand: true });
    try { sessionStorage.removeItem(COLD_KEY); } catch { /* fine */ }
  });
  app.on("battle-static", () => { staticScreen(1800); });
  app.on("mission-end", (ev) => {
    if (!CAMPAIGN.has(ev.scenario)) return false; // test battles keep their own result screen
    const r = ev.mission || {};
    (async () => {
      if (ev.scenario === "prologue") {
        if (ev.demo) { // nobody took command: the demo starts over
          app.ui.toast("The demo starts again. Click the war rig to take command.");
          setTimeout(() => { if (app.mode === "battle" && app.battle.demo) battle("prologue"); }, 3000);
          return;
        }
        if (r.won) {
          save.set({ prologueDone: true });
          // The win changes the music: the cutscene score (Vault Chase take 2) from its top, under the result card, on
          // through the cutscene, the side choice, the title and the campaign map.
          music.restart("twist", { fadeIn: 1.2 });
          await new Promise((res) => setTimeout(res, 1500));
          // The win, with Doc Harrow and the numbers, before the twist pulls the rug out.
          const s = ev.stats || {};
          await new Promise((res) => showCard("camp-result", `<h2>Mission accomplished</h2><p>${esc(r.reason || "")}</p>
            <dl><dt>Time</dt><dd>${fmtTime(s.secs || 0)}</dd><dt>Enemies destroyed</dt><dd>${s.kills ?? 0}</dd><dt>Losses</dt><dd>${s.losses ?? 0}</dd></dl>
            <div class="br-buttons"><button class="btn primary" data-a="next">Continue</button></div>`,
          { next: () => { closeCard(); res(); } }, { who: "harrow", line: r.reason }));
          await cutscene("twist");
          await chooseSide();
          autosave("Side chosen");
          await titleCard();
          app.setMode("campaign");
        } else retryCard("The assault failed", r.reason, "prologue");
      } else if (missionById(ev.scenario)) {
        await missionEnd(ev, r);
      } else if (ev.scenario === "ending") {
        // Losing the Core before it wakes is a loss like any other: try again. Only the Thylacine's waking is the ending.
        if (!r.ending) return retryCard("The Core is lost", r.reason, "ending");
        save.set({ endingSeen: true, stats: { ending: ev.stats } });
        await new Promise((res) => setTimeout(res, 1900)); // the static plays out
        await cutscene("ending");
        endCard();
      }
    })();
    return true;
  });
  /** Any campaign mission ends here: won → the outro (if the scenario has one), an autosave, and the result card that
   *  leads on to the next mission; lost → try again. Titles come from the scenario (mission.winTitle / loseTitle). */
  async function missionEnd(ev, r) {
    const id = ev.scenario, { side } = missionById(id), ds = side === "deepseam", who = ds ? "foreman" : "harrow";
    const sc = await scenarioFile(id), M = sc?.mission || {};
    if (!r.won) return retryCard(M.loseTitle || (ds ? "Lease terminated" : "Mission failed"), r.reason, id, who);
    const m = missionById(id).m;
    save.set({ done: { ...(save.get().done || {}), [id]: true }, ...(m.done ? { [m.done]: true } : {}), stats: { [id]: ev.stats } });
    await new Promise((res) => setTimeout(res, 1500));
    if (sc?.cutscenes?.outro) await cutscene([id, "outro"]);
    saves.auto({ ...entryNow("Mission won"), battle: null }); // a campaign-map save: the next mission is open
    if (M.finale) { save.set({ endingSeen: true }); return endCard(side); } // a side's last mission is its ending
    const s = ev.stats || {}, next = nextAfter(id), ending = campaigns?.[side]?.ending;
    const last = missionsOf(side).every((q) => q.n <= m.n || !q.id) && m.n === 10;
    const lead = next ? `Next: ${next.n}. ${next.title}.` : ending && last ? "The Thylacine is ready to wake." : ending ? "The rest of the road is still being built. Skip ahead to the ending?" : "The rest of the campaign is still being built.";
    showCard("camp-result", `<h2>${esc(M.winTitle || (ds ? "Instalment paid" : "Mission accomplished"))}</h2><p>${esc(r.reason || "")}</p>
      <dl><dt>Time</dt><dd>${fmtTime(s.secs || 0)}</dd><dt>Enemies destroyed</dt><dd>${s.kills ?? 0}</dd><dt>Losses</dt><dd>${s.losses ?? 0}</dd>
      ${s.earned ? `<dt>${ds ? "Credits shipped" : "Credits earned"}</dt><dd>${Math.floor(s.earned).toLocaleString("en-AU")}</dd>` : ""}</dl>
      <p class="muted">${esc(lead)}</p>
      <div class="br-buttons">${next || ending ? '<button class="btn primary" data-a="next">Continue</button>' : '<button class="btn primary" data-a="map">Campaign map</button>'}</div>`,
    { next: () => { closeCard(); if (!next) return wake(ending); fresh = { id: next.id, until: performance.now() + 9000 }; app.setMode("campaign"); },
      map: () => { closeCard(); app.setMode("campaign"); } }, { who, line: r.reason });
  }
  function retryCard(title, reason, id, who = "harrow") {
    showCard("camp-result lost", `<h2>${esc(title)}</h2><p>${esc(reason || "")}</p>
      <div class="br-buttons"><button class="btn primary" data-a="retry">Try again</button>${id === "prologue" ? "" : '<button class="btn" data-a="map">Campaign map</button>'}<button class="btn" data-a="menu">Menu</button></div>`,
    { retry: () => battle(id), map: () => { closeCard(); app.setMode("campaign"); }, menu: () => { closeCard(); openMenu(); } }, { who, line: reason });
  }

  // --- #cutscene=<id> ----------------------------------------------------------------------------------------------------
  app.hash.register("cutscene", {
    get: () => playing,
    set: (v) => { if (v && CUTSCENES[v] && playing !== v) cutscene(v); },
  });

  // --- where a visit starts --------------------------------------------------------------------------------------------
  // Extensions install after the URL was applied: a link that names a battle, a cutscene or a place keeps it.
  // A reload during the cold open (the URL then holds only map keys such as #layers=none, or battle=prologue once it
  // has landed) plays the cold open again, as long as the player has not taken command; #intro plays it on request.
  const h = location.hash.replace(/^#/, "");
  const keys = new URLSearchParams(h);
  let replay = false;
  try { replay = sessionStorage.getItem(COLD_KEY) === "1"; } catch { /* no storage: no replay */ }
  // Interrupted mid-battle (a crash, a reload, an update of the published game): straight back to the latest autosave,
  // unless the link asks for something else (another battle, a cutscene, the intro).
  let live = null;
  try { live = localStorage.getItem(LIVE_KEY); } catch { /* fine */ }
  const resume = live && saves.latest()?.battle?.scenario === live ? saves.latest() : null;
  if (resume && !keys.has("intro") && !keys.has("cutscene") && !keys.has("campaign") && (!keys.has("battle") || keys.get("battle") === live)) {
    loadEntry(resume);
    setTimeout(() => app.ui.toast("Back where you were: the latest autosave"), 1500);
  }
  else if (keys.has("intro")) { app.setMode(null); coldOpen(); }
  else if (replay && !save.get().tookCommand && !keys.has("campaign") && !keys.has("cutscene")
    && (!keys.has("battle") || keys.get("battle") === "prologue")) { app.setMode(null); coldOpen(); }
  // A visit with no link of its own (nothing in the address, or only the last map view, #at=…&layers=…, which a return
  // leaves behind and is not a place the player chose) goes where the player is in the story: the campaign screen
  // after the prologue, back into the prologue if they took command and left before winning it, else the cold open.
  // A link that names a place (#city=, #state=, #lens=) still opens on the map.
  else if (!app.mode && [...keys.keys()].every((k) => k === "at" || k === "layers")) {
    const s = save.get();
    if (s.prologueDone) app.setMode("campaign");
    else if (s.tookCommand) battle("prologue");
    else coldOpen();
  }

  /** The cold open: the usaciv bait, the glitch and the metal, one dive into the prologue's live battle (intro.js). */
  async function coldOpen() {
    closeMenu(false);
    closeCard();
    try { sessionStorage.setItem(COLD_KEY, "1"); } catch { /* fine */ }
    if (location.hash) history.replaceState(null, "", location.pathname + location.search); // start from a clean link
    if (app.mode) app.setMode(null);
    await playIntro(app, {
      music,
      startBattle: () => new Promise((resolve) => {
        const off = app.on("battle", () => { off(); resolve(); });
        app.setMode("battle", { scenario: "prologue", cinematic: true, hidden: true });
      }),
    });
  }

  app.campaign = { side: () => save.get().side, chooseSide, mountHead, sayTime, music, save, cutscene, briefing, endCard, openMenu, closeMenu, titleCard };
}
