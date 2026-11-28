// Battle mode: a mission's 1 km battle map on the same canvas and camera, with the RTS on top.
//
//   #battle=<scenario id> opens it; the campaign (ext/campaign) opens its scenarios. A scenario with a `mission`
//   (game/mission.js) shows its objectives, tutorial tips and Core countdown; a side on autopilot is the cold open
//   (click the commander's war rig to take over). Esc or the HUD's Menu button opens the campaign's menu (and pauses);
//   a campaign battle's end goes to the campaign ("mission-end"), any other gets the result screen here.
//
// Controls (spec "Combat: C&C excitement, simple controls"):
//   left click a unit or building = select (Shift adds or removes) · left drag = scroll · Shift + left drag = box select
//   right click = the smart command: move here; with haul crawlers over ore, harvest it; with a building selected,
//     set its rally point; on an enemy, go to it (combat arrives in M4)
//   right or middle drag, WASD / arrow keys, two-finger sideways swipe, or the radar = scroll (no edge scrolling) · wheel / two fingers up-down / pinch = zoom
//   Ctrl+1–9 = set a control group, 1–9 = select it (twice: centre) · E Army · T Attack · R Defend base · G Stop
//   Sidebar: click an icon to build, click READY to place (left click on the map; right click or Esc cancels the
//     placement), right-click an icon to cancel and refund. Deploy: the mobile camp's button (or double-click it).
//   Touch: tap a unit to select, tap the ground to send the selection there, drag to scroll.
//
// The simulation (web/js/game/sim.js) runs at 20 ticks a second in a fixed-step loop; units are drawn every frame,
// interpolated between ticks. Terrain is a static layer (cached map), so it passes through the 90s palette; building
// sprites and icons are snapped to the palette when they are painted.
import { createSim, DT } from "../../game/sim.js";
import { createAI } from "../../game/ai.js";
import { createMission } from "../../game/mission.js";
import { createEffects } from "./effects.js";
import { withSide } from "../../game/variants.js";
import { replaySteps } from "../../game/replay.js";
import { boxSelect, pickUnit, mergeSelection, createGroups } from "../../game/select.js";
import { setHud } from "../../ui/topbar.js";
import { villain } from "../../ui/villain.js";
import { createTerrain } from "./terrain.js";
import { createFog } from "./fog.js";
import { drawUnit, drawSelection } from "./units.js";
import { drawBuilding, drawOre, drawGhost } from "./buildings.js";
import { drawBuildingV } from "./vbuildings.js";
import { drawUnitV } from "./vunits.js";
import { factionOf } from "./vector.js";
import { createSidebar, sideW } from "./sidebar.js";
import { loadSprites, setQuantizer } from "./sprites.js";
import { esc, forTouch } from "../../format.js";

const MAX_SCALE = 140; // css px per km at full zoom: the art is vector, so it stays crisp all the way in
const DEFAULT_SCENARIO = "m4-test";
const RES_KEY = "ausciv.res2"; // the battle's learned pixel-ratio cap (adaptive resolution; v2 forgets caps learned under a 30 fps limit)
const TIPS_FOR = 6 * 60 * 1000; // tutorial prompts run for the first minutes (spec: the first five), then stop

async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

export function install(app) {
  let B = null; // the running battle, or null
  let stepping = false; // true inside sim.step: orders issued then are the AI's or the mission's, not the player's
  const quantize = (cv) => app.retro?.quantizeCanvas?.(cv) ?? cv;

  // --- HUD -----------------------------------------------------------------------------------------------------------
  const hud = document.createElement("div");
  hud.id = "battle-hud";
  hud.className = "panel battle-hud";
  hud.hidden = true;
  hud.innerHTML = `
    <button class="btn" data-act="army" title="Select every combat unit (E)">Army <kbd>(E)</kbd></button>
    <button class="btn" data-act="attack" title="Send the selection, or the whole army, to attack: it picks its own targets, deadliest first (T)">Attack <kbd>(T)</kbd></button>
    <button class="btn" data-act="home" title="Send the selection, or the army, back to the base (R)">Defend base <kbd>(R)</kbd></button>
    <button class="btn" data-act="stop" title="Stop the selection (G)">Stop <kbd>(G)</kbd></button>
    <button class="btn" data-act="deploy" title="Unpack the mobile camp into a Site Office here (B)" hidden>Deploy <kbd>(B)</kbd></button>
    <button class="btn" data-act="unload" title="Drop the ramp: everyone aboard steps off onto the nearest dry land (U)" hidden>Unload <kbd>(U)</kbd></button>
    <button class="btn" data-act="harvest" title="Send the selected haul crawlers back to harvesting (C)" hidden>Harvest <kbd>(C)</kbd></button>
    <button class="btn" data-act="repair" title="Repair the selected buildings, or stop repairing them (V)" hidden>Repair <kbd>(V)</kbd></button>
    <button class="btn" data-act="sell" title="Sell this building, 50% back (Delete twice)" hidden>Sell <kbd>(Del)</kbd></button>
    <span class="battle-sel" aria-live="polite"></span>
    <button class="btn battle-speed" data-act="speed" title="Game speed: 1x, 2x, 4x (F)"><span class="bs-icon">▶</span> <b>1×</b> <kbd>(F)</kbd></button>
    <button class="btn battle-exit" data-act="exit" title="The main menu (Esc)">Menu <kbd>(Esc)</kbd></button>`;
  document.body.append(hud);
  // On a phone the selection's name (or the tapped enemy's, with its health) shows in a chip above the command bar.
  const selChip = document.createElement("div");
  selChip.className = "battle-selchip";
  selChip.setAttribute("aria-live", "polite");
  document.body.append(selChip);
  const setSel = (text) => { hud.querySelector(".battle-sel").textContent = text; selChip.textContent = text; document.body.classList.toggle("has-sel", !!text); };
  // The camera keys, bottom left, for as long as the battle runs (hidden with the HUD in a cinematic).
  const camHint = document.createElement("div");
  camHint.className = "battle-camkeys panel";
  camHint.hidden = true;
  camHint.innerHTML = `<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span><b>move</b> · scroll <b>zoom</b> · <kbd>H</kbd> <b>home</b> · <kbd>?</kbd> <b>keys</b></span>`;
  // A reminder, not a fixture: it fades once the camera keys are used, or after CAM_HINT_MS of the battle.
  const CAM_HINT_MS = 20000;
  let camHintTimer = 0;
  const showCamHint = () => {
    camHint.classList.remove("gone");
    camHint.hidden = false;
    clearTimeout(camHintTimer);
    camHintTimer = setTimeout(() => camHint.classList.add("gone"), CAM_HINT_MS);
  };
  window.addEventListener("keydown", (e) => {
    if (!camHint.hidden && /^(w|a|s|d|arrowup|arrowdown|arrowleft|arrowright)$/i.test(e.key)) camHint.classList.add("gone");
  });
  document.body.append(camHint);
  hud.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "army") army();
    else if (act === "attack") attackEnemy();
    else if (act === "home") defendBase();
    else if (act === "stop") stop();
    else if (act === "deploy") deploy();
    else if (act === "unload") unload();
    else if (act === "harvest") harvestSelected();
    else if (act === "sell") sellSelected();
    else if (act === "repair") { const ids = selEntities().filter((e) => e.kind === "building" && e.owner === B.me).map((e) => e.id); if (ids.length) B.sim.issue({ type: "repair", owner: B.me, ids }); }
    else if (act === "exit") openMenu();
    else if (act === "speed") cycleSpeed();
  });
  // --- game speed: F (or the HUD button) cycles 1x → 2x → 4x; the sim runs that many fixed steps per real tick ---------
  const SPEEDS = [1, 2, 4];
  function setSpeed(v) {
    if (!B) return;
    B.speed = SPEEDS.includes(v) ? v : 1;
    const btn = hud.querySelector(".battle-speed");
    btn.querySelector("b").textContent = `${B.speed}×`;
    btn.querySelector(".bs-icon").textContent = B.speed > 1 ? "▶▶" : "▶";
    btn.classList.toggle("fast", B.speed > 1);
    btn.setAttribute("aria-pressed", String(B.speed > 1));
  }
  function cycleSpeed() {
    if (!B || B.demo) return;
    setSpeed(SPEEDS[(SPEEDS.indexOf(B.speed || 1) + 1) % SPEEDS.length]);
    say(B.speed > 1 ? `Fast forward ${B.speed}×` : "Normal speed", performance.now(), "", 0);
  }
  /** Esc / the Menu button: the campaign's main menu if it is installed, else back to the strategic map. */
  function openMenu() {
    if (!app.emit("menu", { from: "battle" })) app.setMode(null);
  }

  /** Restore a saved battle: replay its orders on a fresh sim up to the saved tick, a slice at a time behind a
   *  "Restoring" veil. Returns {ok: hash matches, tip}. */
  async function replay(sim, issue, save, log) {
    const veil = document.createElement("div");
    veil.className = "battle-restore";
    veil.innerHTML = `<div><b>Restoring your game</b><i><s></s></i></div>`;
    document.body.append(veil);
    const bar = veil.querySelector("s");
    try {
      let t0 = performance.now();
      for (const done of replaySteps(sim, issue, save.log, save.tick, (e) => log.push(e), 40)) {
        if (performance.now() - t0 < 30) continue;
        bar.style.width = `${Math.round(100 * done)}%`;
        await new Promise((r) => setTimeout(r, 0));
        if (app.mode !== "battle") return null;
        t0 = performance.now();
      }
    } finally { veil.remove(); }
    return { ok: !save.hash || sim.hash() === save.hash, tip: save.tip };
  }
  /** What a save needs: the scenario, the tick reached, the player's orders and a hash to check the replay against. */
  function snapshot() {
    if (!B || B.demo || B.cinematic || B.over) return null;
    const P = B.sim.players[B.me];
    return { kind: "battle", scenario: B.scenario.id, name: B.scenario.name || B.scenario.id, tick: B.sim.tick, log: B.log.slice(),
      hash: B.sim.hash(), tip: B.tip, credits: Math.floor(P.credits) };
  }
  /** Repair mode: the wrench cursor; clicks on your buildings toggle their repairs. */
  function setRepairMode(on) {
    if (!B) return;
    B.repairMode = !!on;
    if (on) B.placing = null;
    mapCanvas.style.cursor = ""; // the spanner (style.css body.repair-mode #map), at once, before the mouse moves
    document.body.classList.toggle("repair-mode", B.repairMode);
    sidebar.setRepair(B.repairMode);
  }
  /** Pause or resume; app "pause" {on} lets the score hold while the game is paused. */
  function setPaused(on) {
    if (!!B.paused === !!on) return;
    B.paused = !!on;
    B.last = 0;
    app.emit("pause", { on: B.paused });
  }
  const selEntities = () => B.sim.entities.filter((e) => B.selected.includes(e.id));
  const showSel = () => {
    if (!B) return;
    const ins = B.inspect && B.sim.entities.find((e) => e.id === B.inspect);
    if (ins && !B.selected.length) {
      const def = B.sim.types[ins.type] || B.sim.tech.buildings[ins.type] || {};
      const who = B.sim.players[ins.owner]?.faction || "enemy";
      const w = ins.weapon;
      setSel(`Enemy: ${def.name || ins.type} · ${Math.ceil(ins.hp)}/${ins.maxHp}`);
      sidebar.info(`<b class="enemy">${def.name || ins.type}</b> <span class="muted">· ${who === "deepseam" ? "the Deep Seam" : who === "compact" ? "the Iron Compact" : who}</span><br>
        Health <b>${Math.ceil(ins.hp)} / ${ins.maxHp}</b> · armour ${ins.armour}${w ? `<br>Weapon: ${w.projectile}, ${w.damage} dmg, range ${w.range} km` : ""}`);
      return;
    }
    const sel = selEntities();
    const n = sel.length;
    setSel(n === 1 ? (B.sim.types[sel[0].type]?.name || B.sim.tech.buildings[sel[0].type]?.name || sel[0].type)
      : n ? `${n} selected` : "");
    hud.querySelector('[data-act="deploy"]').hidden = !sel.some((e) => e.type === "mobile_camp");
    const ub = hud.querySelector('[data-act="unload"]'), loaded = sel.filter((e) => e.cargo?.length);
    ub.hidden = !loaded.length;
    if (loaded.length) ub.innerHTML = `Unload ${loaded.reduce((a, e) => a + e.cargo.length, 0)} <kbd>(U)</kbd>`;
    hud.querySelector('[data-act="harvest"]').hidden = !sel.some((e) => e.job);
    hud.querySelector('[data-act="sell"]').hidden = !(sel.length === 1 && sel[0].kind === "building");
    const fixable = sel.filter((e) => e.kind === "building" && e.owner === B.me && (e.hp < e.maxHp || e.repairing));
    const rb = hud.querySelector('[data-act="repair"]');
    rb.hidden = !fixable.length;
    rb.textContent = fixable.length && fixable.every((e) => e.repairing) ? "Stop repair" : "Repair";
    const b = sel.length === 1 && sel[0].kind === "building" ? sel[0] : null;
    sidebar.info(b ? `<b>${B.sim.tech.buildings[b.type].name}</b>${b.powered ? "" : ' <span class="warn">· no power</span>'}<br>
      <span class="muted">${B.sim.tech.buildings[b.type].note || ""}${B.sim.tech.buildings[b.type].produces ? " Right-click the map to set its rally point." : ""}</span>` : "");
  };

  // --- voices: units answer the radio when clicked and ordered (web/assets/voices, made by tools/voices.mjs) ---------
  let voiceLines = null;
  let announcer = null; // faction → {ready: [urls]}: the base's announcer ("Construction complete")
  let rallies = null; // scenario id → {src, speaker, text}: the rallying cry as a mission starts
  fetch("assets/voices/manifest.json").then((r) => (r.ok ? r.json() : null)).then((m) => {
    voiceLines = m?.units || null; announcer = m?.announcers || null; rallies = m?.rallies || null;
  }).catch(() => {});
  const voiceTurn = new Map(); // "type:event" → next line, so lines rotate
  function voice(units, event) {
    const audio = app.campaign?.music;
    if (!audio?.voice || !voiceLines || !units.length) return;
    // The squad's most common type speaks (ties: the first selected).
    const count = new Map();
    for (const u of units) count.set(u.type, (count.get(u.type) || 0) + 1);
    const type = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const lines = voiceLines[type]?.[event];
    if (!lines?.length) return;
    const key = `${type}:${event}`, k = voiceTurn.get(key) || 0;
    voiceTurn.set(key, k + 1);
    audio.voice(lines[k % lines.length], { cut: event !== "select" });
  }
  /** A dying soldier's cry (voices "death" lines), at most one every 1.5 s so a massacre is not a choir. */
  let yelpAt = 0;
  function yelp(type) {
    const audio = app.campaign?.music, lines = voiceLines?.[type]?.death;
    if (!audio?.voice || !lines?.length || performance.now() - yelpAt < 1500) return;
    yelpAt = performance.now();
    audio.voice(lines[Math.floor(Math.random() * lines.length)], { cut: true });
  }

  // --- commands ----------------------------------------------------------------------------------------------------
  const mine = () => B.sim.entities.filter((e) => e.owner === B.me);
  const alive = () => new Set(B.sim.entities.map((e) => e.id));
  function select(ids, { quiet = false } = {}) {
    const before = B.selected.join();
    B.selected = ids.filter((id) => B.sim.entities.some((e) => e.id === id && e.owner === B.me));
    if (B.selected.length) B.inspect = null;
    if (!quiet && B.selected.length && B.selected.join() !== before) {
      app.campaign?.music?.sfx?.("select");
      voice(selEntities().filter((e) => e.kind !== "building"), "select");
    }
    showSel();
    app.requestDraw();
  }
  function command(x, y) {
    const sel = selEntities();
    if (!sel.length) return;
    B.ordered = true;
    app.campaign?.music?.sfx?.("order");
    const g = B.sim.grid;
    // A selected building: right-click sets its rally point.
    if (sel.length === 1 && sel[0].kind === "building") {
      B.sim.issue({ type: "rally", id: sel[0].id, x, y });
      B.marker = { x, y, t0: performance.now() };
      return;
    }
    // A mixed group's orders are for the fighters: haul crawlers in it keep mining (they take orders only on their own).
    const all = sel.filter((e) => e.kind !== "building");
    const units = all.some((e) => !e.job) ? all.filter((e) => !e.job) : all;
    const f = B.sim.fog[B.me];
    const enemy = pickUnit(B.sim.entities.filter((e) => e.owner !== B.me && f.visible[g.cellAt(e.x, e.y)]), x, y, 0.5);
    const cell = g.cellAt(x, y);
    const crawlers = units.filter((e) => e.job);
    if (!enemy && crawlers.length && cell >= 0 && B.sim.ore.amount[cell] > 0) {
      B.sim.issue({ type: "harvest", ids: crawlers.map((e) => e.id), x, y });
      const rest = units.filter((e) => !e.job);
      if (rest.length) B.sim.issue({ type: "move", ids: rest.map((e) => e.id), x, y });
      B.marker = { x, y, t0: performance.now(), ore: true };
      return;
    }
    // One of your own transports: foot soldiers (and small beasts) climb aboard.
    const ride = pickUnit(B.sim.entities.filter((e) => e.owner === B.me && B.sim.types[e.type]?.transport), x, y, 0.6);
    const riders = units.filter((e) => e.kind === "infantry");
    if (ride && riders.length) {
      B.sim.issue({ type: "board", ids: riders.map((e) => e.id), target: ride.id });
      B.marker = { x: ride.x, y: ride.y, t0: performance.now() };
      voice(riders, "move");
      return;
    }
    // An enemy (unit, or a building whose footprint was clicked): fighters attack it, lobbyists capture a building.
    const enemyBuilding = !enemy && B.sim.entities.find((b) => b.kind === "building" && b.owner !== B.me
      && x >= g.ox + b.cx && x < g.ox + b.cx + b.w && y >= g.oy + b.cy && y < g.oy + b.cy + b.h && f.explored[g.cellAt(b.x, b.y)]);
    const foe = enemy || enemyBuilding;
    if (foe) {
      const fighters = units.filter((e) => e.weapon).map((e) => e.id);
      const lobby = units.filter((e) => e.capture).map((e) => e.id);
      if (fighters.length) B.sim.issue({ type: "attack", ids: fighters, target: foe.id });
      if (lobby.length && foe.kind === "building") B.sim.issue({ type: "capture", ids: lobby, target: foe.id });
      const rest = units.filter((e) => !e.weapon && !(e.capture && foe.kind === "building")).map((e) => e.id);
      if (rest.length) B.sim.issue({ type: "move", ids: rest, x: foe.x, y: foe.y });
      B.marker = { x: foe.x, y: foe.y, t0: performance.now(), enemy: true };
      B.lock = { id: foe.id, t0: performance.now() }; // the lock-on reticle snaps onto it
      voice(units, "attack");
      return;
    }
    B.sim.issue({ type: "move", ids: units.map((e) => e.id), x, y });
    B.marker = { x, y, t0: performance.now() };
    voice(units, "move");
  }
  function army() {
    select(mine().filter((e) => e.kind !== "building" && !e.job && e.type !== "mobile_camp").map((e) => e.id));
  }
  /** The Attack command: the selected fighters, or the whole army, go on assault (game/tactics.js picks targets). */
  function attackEnemy() {
    const pool = B.selected.length ? selEntities() : mine();
    const ids = pool.filter((e) => e.kind !== "building" && !e.job && (e.weapon || e.capture)).map((e) => e.id);
    if (!ids.length) { app.ui.toast("No fighters to send"); return; }
    B.sim.issue({ type: "assault", ids });
    B.ordered = true;
    // Show where it will strike first: the nearest visible armed enemy, else the nearest scouted building.
    const g = B.sim.grid, f = B.sim.fog[B.me];
    const us = B.sim.entities.filter((e) => ids.includes(e.id));
    const cx = us.reduce((a, e) => a + e.x, 0) / us.length, cy = us.reduce((a, e) => a + e.y, 0) / us.length;
    const foes = B.sim.entities.filter((e) => e.owner !== B.me && (e.kind === "building" ? f.explored : f.visible)[g.cellAt(e.x, e.y)]);
    if (!foes.length) { say("No targets in sight", performance.now(), "warn", 0); return; }
    const first = foes.reduce((b, e) => ((e.x - cx) ** 2 + (e.y - cy) ** 2 < (b.x - cx) ** 2 + (b.y - cy) ** 2 ? e : b));
    B.marker = { x: first.x, y: first.y, t0: performance.now(), enemy: true };
    if (first.id) B.lock = { id: first.id, t0: performance.now() }; // the lock-on reticle on its first target
    say("Attacking", performance.now(), "", 0);
    voice(B.sim.entities.filter((e) => ids.includes(e.id)), "attack");
  }
  function defendBase() {
    const ids = B.selected.length ? B.selected : mine().filter((e) => e.kind !== "building" && !e.job).map((e) => e.id);
    const so = B.sim.entities.find((e) => e.owner === B.me && e.type === "site_office");
    const [x, y] = so ? B.sim.exitPoint(so) : B.base;
    B.sim.issue({ type: "move", ids, x, y });
    B.marker = { x, y, t0: performance.now() };
  }
  function stop() {
    if (B.selected.length) B.sim.issue({ type: "stop", ids: B.selected });
  }
  function unload() {
    const ids = selEntities().filter((e) => e.cargo?.length && e.owner === B.me).map((e) => e.id);
    if (ids.length) B.sim.issue({ type: "unload", ids });
  }
  function deploy() {
    for (const e of selEntities()) if (e.type === "mobile_camp") B.sim.issue({ type: "deploy", id: e.id });
    setTimeout(() => { if (B) { select(B.selected); app.cam.stop(); } }, 120);
  }
  function sellSelected() {
    const b = selEntities().find((e) => e.kind === "building");
    if (b) { B.sim.issue({ type: "sell", id: b.id }); select([]); }
  }
  function harvestSelected() {
    const ids = selEntities().filter((e) => e.job).map((e) => e.id);
    if (ids.length) B.sim.issue({ type: "harvest", ids });
  }

  // --- callouts and the result screen -------------------------------------------------------------------------------
  const mapCanvas = document.getElementById("map");
  const callout = document.createElement("div");
  callout.className = "battle-callout";
  callout.setAttribute("role", "status");
  callout.hidden = true;
  document.body.append(callout);
  let calloutTimer = 0;
  /** Show a C&C-style callout (text in v1; recorded voices come later). Each message has its own cooldown. */
  function say(text, now, tone = "", cooldown = 4000) {
    if (now - (B.said[text] || -1e9) < cooldown) return;
    B.said[text] = now;
    if (!radioEl.hidden && tone !== "alarm") { B.afterRadio = [text, tone]; return; } // not over the rally: after it
    callout.textContent = text;
    callout.className = `battle-callout ${tone}`;
    callout.hidden = false;
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => (callout.hidden = true), 2400);
  }
  // The rally: a sergeant (or a shift boss) on the radio as an early mission starts, subtitled with the speaker.
  const radioEl = document.createElement("div");
  radioEl.className = "battle-radio";
  radioEl.setAttribute("role", "status");
  radioEl.hidden = true;
  document.body.append(radioEl);
  let radioTimer = 0;
  // The rally has priority: `delay` ms in it goes on the radio, over unit barks (it cuts them), and callouts and the
  // tutorial head wait for it. It only waits for the screen to be the battle itself: no menu, cutscene, briefing or
  // result screen, the game running. (Waiting for silence lost it: in a fight, barks and tips never leave a second.)
  function rally(delay) {
    if (!B || B.rallied || B.rallyAt) return;
    B.rallyAt = performance.now() + delay;
    const src = rallies?.[B.scenario.id]?.src;
    if (src) app.campaign?.music?.preloadVoices?.([src]); // decoded by the time it is due
  }
  const shown = (sel) => [...document.querySelectorAll(sel)].some((el) => !el.hidden && !el.closest("[hidden]") && el.getClientRects().length);
  function onStage() {
    return !B.over && !B.paused && !B.demo && !B.cinematic && !B.hidden && !document.hidden && app.mode === "battle"
      && resultEl.hidden && !shown(".cutscene, .camp-menu, .camp-card, .cm-inner, .it-card, .intro-timeline");
  }
  function checkRally(now) {
    if (!B.rallyAt || B.rallied) return;
    if (now < B.rallyAt || !onStage()) return;
    const r = rallies?.[B.scenario.id];
    if (!rallies) return; // the voice manifest is still loading
    B.rallied = true;
    if (!r) return;
    radioEl.innerHTML = `<span class="br-who"><i></i></span><span class="br-line"></span>`;
    radioEl.querySelector(".br-who").append(r.speaker);
    radioEl.querySelector(".br-line").textContent = r.text;
    radioEl.hidden = false;
    if (!callout.hidden) { B.afterRadio = [callout.textContent, callout.className.replace("battle-callout", "").trim()]; callout.hidden = true; }
    clearTimeout(radioTimer);
    const b = B;
    radioTimer = setTimeout(() => {
      radioEl.hidden = true;
      const next = b.afterRadio;
      b.afterRadio = null;
      if (next && B === b) say(next[0], performance.now(), next[1], 0); // the callout it held back
    }, 1800 + 65 * r.text.length);
    app.campaign?.music?.voice?.(r.src, { hold: true });
  }
  function callouts(events, now) {
    if (B.demo || B.rogue) return; // the cold open plays itself; the Core's rampage speaks for itself
    for (const ev of events) {
      const mineEv = ev.owner === B.me;
      if ((ev.type === "attacked" || ev.type === "unit" || ev.type === "ready" || (ev.type === "death" && ev.item === "haul_crawler")) && mineEv && ev.x != null) B.alertAt = [ev.x, ev.y];
      if (ev.type === "attacked" && mineEv) say("Base under attack", now, "alarm", 12000);
      else if (ev.type === "ready" && mineEv) say("Construction complete", now, "", 500);
      else if (ev.type === "repairing" && mineEv) say("Repairing", now, "", 800);
      else if (ev.type === "storm") { say(ev.on ? "Storm front: sight cut" : "The storm passes", now, ev.on ? "warn" : "", 0); }
      else if (ev.type === "repaired" && mineEv) say("Repair complete", now, "", 800);
      else if (ev.type === "repair-stalled" && mineEv) say("Insufficient funds: repairs on hold", now, "warn", 6000);
      else if (ev.type === "unit" && mineEv && ev.free) say("Out of crawlers: a free haul crawler is on its way", now, "", 0);
      else if (ev.type === "unit" && mineEv) { B.trained++; say("Unit ready", now, "", 1500); }
      else if (ev.type === "death" && mineEv && ev.item === "haul_crawler") say("Haul crawler destroyed", now, "alarm", 0);
      else if (ev.type === "death" && mineEv) say(ev.kind === "building" ? "Building lost" : "Unit lost", now, "warn", ev.kind === "building" ? 3000 : 6000);
      else if (ev.type === "captured" && ev.from === B.me) say("Building captured by a lobbyist", now, "alarm", 3000);
      else if (ev.type === "captured" && mineEv) say("Building captured", now, "", 3000);
      else if (ev.type === "board" && mineEv) say("All aboard", now, "", 1500);
      else if (ev.type === "unload" && mineEv) say("Ramp down: troops ashore", now, "", 1500);
      else if (ev.type === "unload-failed" && mineEv) say("Too far out: bring it to the beach to unload", now, "warn", 2500);
      else if (ev.type === "mine" && !mineEv) say("Mine!", now, "alarm", 2500);
      else if (ev.type === "joined" && mineEv) say("Reinforcements found: they join you", now, "", 0);
      else if (ev.type === "reinforcements" && ev.say) { say(ev.say, now, mineEv ? "" : "alarm", 0); if (!mineEv) B.alertAt = [ev.x, ev.y]; }
      else if (ev.type === "reinforcements" && mineEv) { say("Reinforcements have arrived", now, "", 0); B.alertAt = [ev.x, ev.y]; }
      else if (ev.type === "landing" && ev.say) { say(ev.say, now, mineEv ? "" : "alarm", 0); if (!mineEv) B.alertAt = [ev.tx, ev.ty]; }
      else if (ev.type === "sold" && mineEv) say(ev.kickback ? "Kickback received" : "Building sold", now, "", 1000);
      else if (ev.type === "surge" && mineEv) say("SURGE! Feel the vibe", now, "", 1000);
      else if (ev.type === "deploy-failed" && mineEv) say(`Can't deploy here: ${ev.reason.toLowerCase()}. Drive it to open ground`, now, "warn", 1500);
      else if (ev.type === "robot" && mineEv) { say(ev.founded ? "Humanoid online: it is founding its own base" : "Humanoid online: it joins the robot works", now, "", 0); B.alertAt = [ev.x, ev.y]; }
      else if (ev.type === "unit-cap" && mineEv) say(`Unit limit reached (${ev.cap})`, now, "warn", 8000);
      else if (ev.type === "ore-depleted" && mineEv) { say("Ore field depleted: expand to a new field", now, "warn", 0); B.alertAt = [ev.x, ev.y]; }
      else if (ev.type === "no-ore" && mineEv) { say("No ore in reach: harvesters idle", now, "warn", 0); B.alertAt = [ev.x, ev.y]; }
    }
  }
  /** Sound effects for what happens on screen (or nearby), louder the closer to the middle of the view. */
  function sounds(events) {
    const audio = app.campaign?.music;
    if (!audio?.sfx) return;
    const v = app.cam.view(), cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2, R = Math.max(v.x1 - v.x0, v.y1 - v.y0) * 0.75;
    const near = (ev) => (ev.x == null ? 1 : Math.max(0, 1 - Math.hypot(ev.x - cx, ev.y - cy) / R));
    for (const ev of events) {
      const mineEv = ev.owner === B.me;
      if (ev.type === "shot") { const k = near(ev); if (k > 0) audio.sfx(ev.kind === "bullet" ? "bullet" : ev.kind, k * 0.8); }
      else if (ev.type === "death") {
        const k = near(ev);
        if (k <= 0) continue;
        const pan = ev.x == null ? 0 : Math.max(-1, Math.min(1, (ev.x - cx) / ((v.x1 - v.x0) / 2))) * 0.7;
        const kind = ev.kind === "building" ? "building" : ev.kind === "infantry" ? "infantry" : ev.item === "branded_drone" ? "drone" : "vehicle";
        if (ev.crushed) { audio.sfx("squish", Math.max(0.3, k)); continue; } // run over: a wet crunch, no death cry
        if (B.sim.tech.units[ev.item]?.category === "beasts") { audio.sfx("critter", Math.max(0.3, k)); continue; } // a yelp and a flump
        if (audio.destroy) audio.destroy(kind, { v: k, pan });
        else audio.sfx(ev.kind === "building" ? "bigboom" : "boom", k);
        if (ev.kind === "infantry" && k > 0.35) yelp(ev.item); // the comic death cry, if one is near enough
      }
      else if (ev.type === "zap") audio.sfx("zap", Math.max(0.4, near(ev)));
      else if (ev.type === "core-online") (audio.destroy ? audio.destroy("building", { v: 1 }) : audio.sfx("bigboom", 1));
      else if (B.demo || B.rogue) continue;
      else if (ev.type === "ready" && mineEv) {
        audio.sfx("ready");
        // Your faction's announcer: "Construction complete", in its own voice (lines rotate).
        const lines = announcer?.[B.sim.players[B.me]?.faction]?.ready;
        if (lines?.length && audio.voice) { B.annTurn = (B.annTurn || 0) + 1; audio.voice(lines[B.annTurn % lines.length], { cut: true }); }
      }
      else if (ev.type === "unit" && mineEv) audio.sfx("unit");
      else if (ev.type === "built" && B.sim.tick > 1) { // construction: yours in full, theirs if it is on screen
        const at = B.sim.entities.find((e) => e.id === ev.id), k = mineEv ? 1 : at ? near(at) * 0.6 : 0;
        if (k > 0.05) audio.sfx("construct", k);
      } else if (ev.type === "sold") {
        const k = mineEv ? 1 : ev.x != null ? near(ev) * 0.6 : 0;
        if (k > 0.05) audio.sfx("deconstruct", k);
      }
      else if (ev.type === "surge" && mineEv) audio.sfx("surge");
      else if (ev.type === "attacked" && mineEv && performance.now() - (B.alarmAt || 0) > 12000) { B.alarmAt = performance.now(); audio.sfx("alarm"); }
    }
  }
  const resultEl = document.createElement("div");
  resultEl.className = "battle-result panel";
  resultEl.hidden = true;
  document.body.append(resultEl);
  // The mission panel (objectives, tutorial tip) and the cold open's banner.
  const missionEl = document.createElement("div");
  missionEl.className = "battle-mission panel";
  missionEl.hidden = true;
  missionEl.setAttribute("aria-live", "polite");
  document.body.append(missionEl);
  const demoEl = document.createElement("div");
  demoEl.className = "battle-demo";
  demoEl.hidden = true;
  demoEl.innerHTML = `<span class="bd-tag">LIVE</span> ${forTouch("Click the war rig to take command")}`;
  document.body.append(demoEl);
  let missionSig = "", tipHead = null, lastTip = "";
  const missionBody = document.createElement("div");
  const tipFace = document.createElement("div");
  tipFace.className = "bm-face";
  // On a phone the whole panel folds into a small icon (the done count; a dot when a new objective or tip arrives);
  // the choice is remembered. The minimise button and the icon only show on compact screens (style.css).
  const MINI_KEY = "ausciv.objectivesMini";
  const miniBtn = document.createElement("button");
  miniBtn.className = "bm-minimise";
  miniBtn.setAttribute("aria-label", "Minimise the objectives"); miniBtn.title = "Minimise (O)";
  miniBtn.textContent = "–";
  const miniIcon = document.createElement("button");
  miniIcon.className = "bm-icon";
  miniIcon.setAttribute("aria-label", "Show the objectives"); miniIcon.title = "Objectives (O)";
  const setMini = (on) => {
    missionEl.classList.toggle("mini", on);
    if (!on) missionEl.classList.remove("news");
    try { localStorage.setItem(MINI_KEY, on ? "1" : "0"); } catch { /* fine */ }
  };
  miniBtn.addEventListener("click", () => setMini(true));
  miniIcon.addEventListener("click", () => setMini(false));
  try { if (localStorage.getItem(MINI_KEY) === "1") missionEl.classList.add("mini"); } catch { /* fine */ }
  missionEl.append(missionBody, tipFace, miniBtn, miniIcon);
  missionEl.addEventListener("click", (e) => {
    const h = e.target.closest(".bm-head");
    if (!h) return;
    missionEl.classList.toggle("open");
    h.setAttribute("aria-expanded", String(missionEl.classList.contains("open")));
  });
  function updateMission(now) {
    const M = B.mission;
    if (!M || B.demo || B.rogue || B.cinematic) { missionEl.hidden = true; return; }
    const tip = currentTip(now);
    const sig = M.objectives.map((o) => `${o.id}${o.done ? 1 : 0}`).join() + "|" + (tip?.text || "");
    if (sig === missionSig) { talkTip(tip); return; }
    missionSig = sig;
    missionEl.hidden = false;
    const nDone = M.objectives.filter((o) => o.done).length;
    miniIcon.innerHTML = `<span class="bm-icon-glyph" aria-hidden="true">◎</span><b>${nDone}/${M.objectives.length}</b>`;
    if (missionEl.classList.contains("mini")) missionEl.classList.add("news"); // something changed while it was folded
    // The header is a button: on a phone the list folds away to it (style.css), and a tap opens it again.
    missionBody.innerHTML = villain(`<h3><button class="bm-head" aria-expanded="${missionEl.classList.contains("open")}">Objectives <span class="bm-count">${nDone}/${M.objectives.length}</span></button></h3><ul>${M.objectives.filter((o) => !o.done).map((o) => `<li>▢ ${o.text}</li>`).join("")}${nDone ? `<li class="done bm-done" title="${esc(M.objectives.filter((o) => o.done).map((o) => o.text).join(" · "))}">✔ ${nDone} done</li>` : ""}</ul>
      ${tip ? `<p class="bm-tip"><b>${B.sim.players[B.me]?.faction === "deepseam" ? "FOREMAN" : "HARROW"}</b> ${forTouch(tip.text)}</p>` : ""}`);
    // Doc Harrow on the comms link, talking each time a new tip comes up.
    tipFace.hidden = !tip;
    if (tip && !tipHead && app.campaign?.mountHead) tipHead = app.campaign.mountHead(tipFace, B.sim.players[B.me]?.faction === "deepseam" ? "foreman" : "harrow", { size: 64 });
    talkTip(tip);
  }
  /** Doc Harrow (or the Foreman) talks each new tip, but not over the rally on the radio. */
  function talkTip(tip) {
    if (tip && tip.text !== lastTip && radioEl.hidden && !(B.rallyAt && !B.rallied)) { lastTip = tip.text; tipHead?.talk(app.campaign.sayTime(tip.text)); }
  }
  /** Tutorial prompts: the first not-yet-done step of scenario.tutorial, for the first few minutes. */
  function tipDone(c) {
    if (!c) return false;
    if (c.selected) return selEntities().some((e) => e.type === c.selected);
    if (c.selectedArmy) return selEntities().filter((e) => e.weapon && e.kind !== "building").length >= c.selectedArmy;
    if (c.ordered) return !!B.ordered;
    if (c.any) return c.any.some(tipDone);
    if (c.lostSince) return B.sim.players[B.me].losses - B.lossesFrom >= c.lostSince;
    if (c.trained) return B.trained >= c.trained;
    if (c.after != null) return (performance.now() - B.tipsFrom) / 1000 >= c.after;
    return B.mission.check(c);
  }
  function currentTip(now) {
    const steps = B.scenario.tutorial;
    if (!steps) return null;
    // Skip ahead past any later step that is already done (deploying the camp also ends "select the camp").
    for (let k = steps.length - 1; k >= B.tip; k--) if (tipDone(steps[k].done)) { B.tip = k + 1; break; }
    const step = steps[B.tip];
    // A step with `when` waits for it (e.g. "lost a few units") and isn't bound by the first-minutes limit.
    if (step?.when) return tipDone(step.when) ? step : null;
    return step && now - B.tipsFrom <= TIPS_FOR ? step : null;
  }
  /** Search during a battle: a town on this battlefield centres the camera on it; anything else (a town elsewhere, a
   *  state) is out of reach, so say so instead of flying the camera off the map and opening the strategic card. */
  function searchPick(r) {
    if (!B || B.hidden) return false; // free roam before the cold open: the map's own search
    const c = r.city, b = B.terrain.bounds, now = performance.now();
    if (c && c.x >= b.x0 && c.x <= b.x1 && c.y >= b.y0 && c.y <= b.y1) { centreOn(c.x, c.y); say(c.name, now, "", 0); }
    else say(`${r.name || "That place"} is off this battlefield`, now, "warn", 0);
    return true;
  }
  /** The cold open: hand the Collective from its autopilot to the player. */
  function takeOver(unit) {
    if (!B?.demo) return;
    B.demo = false;
    app.lockCamera?.(false); // the player has command: the camera is theirs
    B.sim.issue({ type: "autopilot", owner: B.me, on: false });
    B.tipsFrom = performance.now();
    B.lossesFrom = B.sim.players[B.me].losses;
    demoEl.hidden = true;
    hud.hidden = false; showCamHint();
    sidebar.show(B);
    // The rally is the takeover's announcement, half a second in: in place of the rig's bark and the callout.
    const rallyHere = rallies ? !!rallies[B.scenario.id] : true; // still loading: assume one
    select(unit ? [unit.id] : [], { quiet: rallyHere });
    if (rallyHere) rally(500);
    else say("Commander on deck", performance.now(), "", 0);
    app.emit("takeover", { scenario: B.scenario.id });
  }
  const commanderUnit = () => B.sim.entities.find((e) => e.owner === B.me && e.tag === "commander")
    || B.sim.entities.find((e) => e.owner === B.me && e.type === "war_rig");

  function showResult(r) {
    const won = r.winners.includes(B.me);
    const P = B.sim.players[B.me];
    resultEl.innerHTML = `<h2>${won ? "Mission accomplished" : "Mission failed"}</h2>
      <p>${villain(r.mission?.reason || (won ? "The Iron Compact's base is rubble." : "Your base has fallen."))}</p>
      <dl><dt>Time</dt><dd>${Math.floor(B.sim.tick / 20 / 60)}:${String(Math.floor(B.sim.tick / 20) % 60).padStart(2, "0")}</dd>
        <dt>Enemies destroyed</dt><dd>${P.kills}</dd><dt>Losses</dt><dd>${P.losses}</dd>
        <dt>Credits earned</dt><dd>${Math.floor(P.earned).toLocaleString("en-AU")}</dd></dl>
      <div class="br-buttons"><button class="btn" data-r="again">Play again</button><button class="btn" data-r="exit">Exit battle</button></div>`;
    resultEl.hidden = false;
    resultEl.onclick = (e) => {
      const a = e.target.closest("[data-r]")?.dataset.r;
      if (a === "exit") app.setMode(null);
      else if (a === "again") { const id = B.scenario.id; app.setMode(null); app.setMode("battle", { scenario: id }); }
    };
  }

  /** The battle is over: the campaign takes it from here if it is installed, else the result screen. */
  function finish(r) {
    const P = B.sim.players[B.me];
    const stats = { secs: B.sim.tick / 20, kills: P.kills, losses: P.losses, earned: Math.floor(P.earned) };
    missionEl.hidden = true;
    if (app.emit("mission-end", { scenario: B.scenario.id, result: r, mission: r.mission || null, demo: B.demo, stats })) return;
    showResult(r);
  }

  // --- sidebar -------------------------------------------------------------------------------------------------------
  const sidebar = createSidebar(app, {
    onBuild: (item, n = 1) => B && B.sim.issue({ type: "build", owner: B.me, item, n }),
    onCancel: (category, item, all = false) => {
      if (!B) return;
      B.sim.issue({ type: "cancel", owner: B.me, category, item, all });
      if (B.placing === item) B.placing = null;
    },
    onPlace: (item) => { if (B) { sidebar.close(); B.placing = item; app.ui.toast(`Place the ${B.sim.tech.buildings[item].name}: left click · right click cancels`); } },
    onSurge: () => B && B.sim.issue({ type: "surge", owner: B.me }),
    onRepair: () => B && setRepairMode(!B.repairMode),
    onRadar: (fx, fy) => {
      if (!B) return;
      const [x, y] = sidebar.radarToWorld(B, fx, fy);
      app.cam.stop();
      app.cam.x = x + sideW() / 2 / app.cam.scale;
      app.cam.y = y;
      app.cam.clamp();
      app.moved();
      app.requestDraw();
    },
  });

  /** Top-left cell for a building of `item` centred under the pointer. */
  function placeCell(item, x, y) {
    const [w, h] = B.sim.tech.buildings[item].size;
    const g = B.sim.grid;
    return [Math.round(x - g.ox - w / 2), Math.round(y - g.oy - h / 2)];
  }

  // --- input -------------------------------------------------------------------------------------------------------
  const world = (e) => app.cam.toWorld(e.clientX, e.clientY);
  const TOUCH_HOLD = 320; // ms a finger rests before a drag draws a selection box instead of panning
  function onInput(type, e) {
    if (!B || B.hidden) return false; // the cold open's bait: the map is usaciv's until the battle shows
    if (B.cinematic) return true; // mid-dive: the intro owns the input
    const canvas = e.target;
    if (type === "contextmenu") return true;
    if (type === "pointerdown") {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      app.cam.stop();
      B.ptr = { id: e.pointerId, button: e.button, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType === "touch", shift: e.shiftKey, t0: performance.now() };
      // A finger that rests still for TOUCH_HOLD ms starts a selection box (it buzzes, and the box shows at once).
      if (B.ptr.touch && !B.placing && !B.demo) {
        const p = B.ptr;
        p.hold = setTimeout(() => {
          if (B?.ptr !== p || p.moved > 4) return;
          p.boxed = true;
          navigator.vibrate?.(15);
          B.box = { x0: p.x0, y0: p.y0, x1: p.x, y1: p.y };
          app.requestDraw();
        }, TOUCH_HOLD);
      }
      return true;
    }
    if (type === "pointermove") {
      B.mouse = world(e);
      const p = B.ptr;
      if (!p || p.id !== e.pointerId) {
        // In repair mode the stylesheet's spanner cursor shows (an inline cursor here would hide it).
        canvas.style.cursor = B.repairMode ? "" : B.placing ? "copy" : B.selected.length ? "crosshair" : "default";
        if (B.placing) app.requestDraw();
        return true;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      p.moved += Math.abs(dx) + Math.abs(dy);
      // Left-drag pans the view (as do right- and middle-drag and touch); Shift + left-drag draws the selection box. On a
      // touch screen, press and hold (TOUCH_HOLD ms, still) and then drag: the selection box.
      const box = (p.button === 0 && p.shift && !p.touch || p.boxed) && !B.placing && !B.demo;
      const pan = !box && (p.button <= 2 || p.touch);
      if (pan && p.moved > 4) {
        app.cam.panBy(dx, dy);
        app.moved();
        app.requestDraw();
      } else if (box && (p.moved > 5 || p.boxed)) {
        B.box = { x0: p.x0, y0: p.y0, x1: p.x, y1: p.y };
        app.requestDraw();
      }
      return true;
    }
    if (type === "pointerup" || type === "pointercancel") {
      const p = B.ptr;
      B.ptr = null;
      if (p?.hold) clearTimeout(p.hold);
      if (!p || type === "pointercancel") { B.box = null; return true; }
      const [x, y] = world(e);
      if (B.placing) {
        if (p.button === 2 && p.moved <= 4) { B.placing = null; app.requestDraw(); return true; }
        if (p.button === 0 && p.moved <= 6) {
          const [cx, cy] = placeCell(B.placing, x, y);
          const ok = B.sim.canPlace(B.me, B.placing, cx, cy);
          if (ok.ok) { B.sim.issue({ type: "place", owner: B.me, item: B.placing, cx, cy }); B.placing = null; }
          else app.ui.toast(ok.reason);
        }
        app.requestDraw();
        return true;
      }
      if (B.demo) {
        // The cold open: only the commander's war rig (or, if it fell, any of ours) answers a click.
        if (p.moved <= 6) {
          const c = commanderUnit();
          const own = pickUnit(mine().filter((u) => u.kind !== "building"), x, y, 0.6 + 10 / app.cam.scale);
          if (c && Math.hypot(c.x - x, c.y - y) < 0.9 + 14 / app.cam.scale) takeOver(c);
          else if (!c && own) takeOver(own);
          else app.ui.toast(forTouch("Click the war rig to take command"));
        }
        B.box = null;
        app.requestDraw();
        return true;
      }
      if ((p.button === 0 || p.boxed) && B.box) {
        const [ax, ay] = app.cam.toWorld(B.box.x0, B.box.y0);
        // Haul crawlers stay on their rounds: a box that catches any fighters leaves the crawlers out (click one, or a
        // box around crawlers alone, to command them).
        let got = boxSelect(B.sim.entities, B.me, ax, ay, x, y);
        const job = new Set(B.sim.entities.filter((u) => u.job && got.includes(u.id)).map((u) => u.id));
        if (job.size && job.size < got.length) got = got.filter((id) => !job.has(id));
        select(got); // a fresh selection (Shift is what draws the box)
        B.box = null;
      } else if (p.moved <= 4 && B.repairMode) {
        // Repair mode (the sidebar's wrench): left-click your buildings to start or stop repairs; right-click ends it.
        if (p.button === 2) setRepairMode(false);
        else {
          const g = B.sim.grid;
          const b = mine().find((b) => b.kind === "building" && x >= g.ox + b.cx && x < g.ox + b.cx + b.w && y >= g.oy + b.cy && y < g.oy + b.cy + b.h);
          if (b && (b.hp < b.maxHp || b.repairing)) B.sim.issue({ type: "repair", owner: B.me, ids: [b.id] });
          else if (b) say("Already at full health", performance.now(), "", 800);
        }
      } else if (p.moved <= 4) {
        const own = pickUnit(mine().filter((u) => u.kind !== "building"), x, y, 0.35 + 6 / app.cam.scale)
          || mine().find((b) => b.kind === "building" && x >= B.sim.grid.ox + b.cx && x < B.sim.grid.ox + b.cx + b.w && y >= B.sim.grid.oy + b.cy && y < B.sim.grid.oy + b.cy + b.h);
        const now = performance.now();
        if (p.button === 2 && !p.touch) command(x, y);
        else if (own) {
          if (own.type === "mobile_camp" && B.lastClick?.id === own.id && now - B.lastClick.t < 350) { select([own.id]); deploy(); }
          else if (own.kind !== "building" && B.lastClick?.id === own.id && now - B.lastClick.t < 350) selectSameType(new Set([own.type]));
          else select(mergeSelection(B.selected, [own.id], e.shiftKey));
          B.lastClick = { id: own.id, t: now };
        } else if (p.touch && B.selected.length) command(x, y);
        else {
          // An enemy under the click (seen now, or a scouted building): inspect it, health and all.
          const f = B.sim.fog[B.me], g = B.sim.grid;
          const foe = pickUnit(B.sim.entities.filter((u) => u.owner !== B.me && u.kind !== "building" && f.visible[g.cellAt(u.x, u.y)]), x, y, 0.35 + 6 / app.cam.scale)
            || B.sim.entities.find((b) => b.kind === "building" && b.owner !== B.me && f.explored[g.cellAt(b.x, b.y)]
              && x >= g.ox + b.cx && x < g.ox + b.cx + b.w && y >= g.oy + b.cy && y < g.oy + b.cy + b.h);
          if (foe && p.button === 0) { if (!e.shiftKey) select([], { quiet: true }); B.inspect = foe.id; showSel(); }
          else if (!e.shiftKey) { B.inspect = null; select([]); }
          // A double click on open ground centres the view there (the camera glides; the zoom stays).
          if (!foe && p.button === 0 && B.lastGround && now - B.lastGround.t < 350 && Math.hypot(x - B.lastGround.x, y - B.lastGround.y) < 12 / app.cam.scale) {
            centreOn(x, y, 300);
            B.lastGround = null;
          } else if (!foe && p.button === 0) B.lastGround = { t: now, x, y };
        }
      }
      app.requestDraw();
      return true;
    }
    return false;
  }

  // --- keyboard (C&C conventions; WASD and the arrows pan, + and - zoom: main.js) ---------------------------------------
  function centreOn(x, y, ms = 350) { app.flyTo(x + sideW() / 2 / app.cam.scale, y, app.cam.scale, ms); }
  function goHome() {
    const hq = B.sim.entities.find((e) => e.owner === B.me && e.kind === "building" && B.sim.tech.buildings[e.type]?.role === "hq")
      || B.sim.entities.find((e) => e.owner === B.me && e.type === "mobile_camp");
    if (hq) centreOn(hq.x, hq.y);
    else centreOn(B.base[0], B.base[1]);
  }
  const onScreen = (e) => { const v = app.cam.view(); return e.x >= v.x0 && e.x <= v.x1 - sideW() / app.cam.scale && e.y >= v.y0 && e.y <= v.y1; };
  /** Every unit of the selected types on screen (Q, or double-click a unit). */
  function selectSameType(types) {
    select(mine().filter((e) => e.kind !== "building" && types.has(e.type) && onScreen(e)).map((e) => e.id));
  }
  function scatter() {
    for (const e of selEntities()) {
      if (e.kind === "building") continue;
      const a = (e.id * 2.399) % (Math.PI * 2);
      B.sim.issue({ type: "move", ids: [e.id], x: e.x + Math.cos(a) * 1.6, y: e.y + Math.sin(a) * 1.6 });
    }
  }
  const views = new Map(); // F1–F4 bookmarks
  function onKey(e) {
    if (!B || B.demo || e.defaultPrevented || e.altKey && !/^Digit[1-9]$/.test(e.code)) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.key === "Pause") { e.preventDefault(); if (!app.emit("menu", { from: "battle" })) setPaused(!B.paused); return; }
    if (B.paused) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const mod = e.ctrlKey || e.metaKey;
    if (/^F[1-4]$/.test(k)) {
      e.preventDefault();
      if (mod) { views.set(k, { x: app.cam.x, y: app.cam.y, s: app.cam.scale }); app.ui.toast(`View saved to ${k}`); }
      else if (views.has(k)) { const v = views.get(k); app.flyTo(v.x, v.y, v.s, 300); }
      return;
    }
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (digit) {
      e.preventDefault();
      const n = +digit;
      if (mod) { B.groups.set(n, B.selected); app.ui.toast(`Group ${n}: ${B.selected.length} selected`); }
      else if (e.shiftKey) { const ids = [...new Set([...B.groups.get(n, alive()), ...B.selected])]; B.groups.set(n, ids); app.ui.toast(`Group ${n}: ${ids.length}`); }
      else {
        const ids = B.groups.get(n, alive());
        const now = performance.now();
        const us = B.sim.entities.filter((u) => ids.includes(u.id));
        if (us.length && (e.altKey || (B.lastGroup?.n === n && now - B.lastGroup.t < 400))) {
          centreOn(us.reduce((a, u) => a + u.x, 0) / us.length, us.reduce((a, u) => a + u.y, 0) / us.length, 300);
        }
        B.lastGroup = { n, t: now };
        if (!e.altKey) select(ids);
      }
      return;
    }
    if (mod) {
      if (k === "a") { e.preventDefault(); select(mine().filter((u) => u.kind !== "building" && onScreen(u)).map((u) => u.id)); }
      return;
    }
    if (k === "e") army();
    else if (k === "t") attackEnemy();
    else if (k === "r") defendBase();
    else if (k === "g") stop();
    else if (k === "f") cycleSpeed();
    else if (k === "h" || k === "Home") goHome();
    else if (k === " ") { e.preventDefault(); if (B.alertAt) centreOn(B.alertAt[0], B.alertAt[1]); }
    else if (k === "q") selectSameType(new Set(selEntities().filter((u) => u.kind !== "building").map((u) => u.type)));
    else if (k === "x") scatter();
    else if (k === "o") setMini(!missionEl.classList.contains("mini")); // objectives: fold to the icon, or open
    else if (k === "u") unload();
    else if (k === "b") deploy();
    else if (k === "c") harvestSelected();
    else if (k === "v") { const ids = selEntities().filter((u) => u.kind === "building" && u.owner === B.me).map((u) => u.id); if (ids.length) B.sim.issue({ type: "repair", owner: B.me, ids }); }
    else if (k === "Tab") { e.preventDefault(); sidebar.cycleTab(e.shiftKey ? -1 : 1); }
    else if (k === "Delete" || k === "Backspace") {
      const b = selEntities().find((u) => u.kind === "building");
      if (!b) return;
      e.preventDefault();
      const now = performance.now();
      if (B.sellArm?.id === b.id && now - B.sellArm.t < 1500) { sellSelected(); B.sellArm = null; }
      else { B.sellArm = { id: b.id, t: now }; app.ui.toast(`Sell the ${B.sim.tech.buildings[b.type].name}? Press Delete again`); }
    }
  }

  // --- drawing -------------------------------------------------------------------------------------------------------
  const terrainLayer = {
    id: "battle-terrain",
    z: 88, // over the strategic map, under the 90s palette pass (89) and the state names
    visible: () => !!B && !B.hidden,
    sig: () => (B ? `${B.scenario.id}${B.cinematic ? "|dive" : ""}` : ""),
    draw(ctx, vp, w, o) {
      if (!B.cinematic) { B.terrain.draw(ctx, vp, o.s); return; }
      // The dive: the battle map shows only where the player has explored (the shroud's own lumpy edges), fading in
      // as the camera closes (zoom 1.2 → 8); everything else fades evenly to the black shroud, so no rectangle shows.
      const u = Math.min(1, Math.max(0, Math.log(o.s / 2) / Math.log(6 / 2)));
      const a = u * u * (3 - 2 * u);
      if (a <= 0) return;
      const c = ctx.canvas, T = ctx.getTransform();
      const g = scratch(diveCanvas, c);
      g.setTransform(T);
      B.terrain.draw(g, vp, o.s);
      const b = B.terrain.bounds;
      g.globalCompositeOperation = "destination-out";
      g.imageSmoothingEnabled = true;
      g.drawImage(B.fog.shroudFor(B.sim.fog[B.me], B.sim.fogVersion), b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
      g.globalCompositeOperation = "source-over";
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = a;
      ctx.drawImage(diveCanvas, 0, 0);
      ctx.restore();
    },
  };
  const diveCanvas = document.createElement("canvas"); // scratch for the dive's feathered battle map
  const fogCanvas = document.createElement("canvas"); // scratch for the dive's fading shroud
  // A scratch canvas the size of `like`, cleared: resized only when the size changes (resizing reallocates it, a full
  // screen's worth of GPU memory every frame of the dive).
  function scratch(cv, like) {
    const g = cv.getContext("2d");
    if (cv.width !== like.width || cv.height !== like.height) { cv.width = like.width; cv.height = like.height; }
    else { g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1; g.clearRect(0, 0, cv.width, cv.height); }
    return g;
  }
  function fogScratch(ctx) {
    const g = scratch(fogCanvas, ctx.canvas);
    g.setTransform(ctx.getTransform());
    return g;
  }
  const worldOverlay = {
    id: "battle-world",
    z: 40,
    draw(ctx, cam) {
      if (!B || B.hidden) return;
      const px = 1 / cam.scale;
      const now = performance.now();
      const a = Math.min(1, B.acc / DT);
      const f = B.sim.fog[B.me];
      const g = B.sim.grid;
      drawOre(ctx, B.sim, cam.view(), f.explored, now / 1000);
      B.effects.drawUnder(ctx, now);
      // Command marker: a shrinking ring where the order went (red on an enemy, amber on ore).
      if (B.marker) {
        const age = (now - B.marker.t0) / 600;
        if (age < 1) {
          ctx.strokeStyle = B.marker.enemy ? "rgba(255,60,40,.95)" : B.marker.ore ? "rgba(255,190,60,.95)" : "rgba(80,255,120,.95)";
          ctx.lineWidth = px * 2;
          ctx.beginPath();
          ctx.arc(B.marker.x, B.marker.y, px * (14 - age * 10), 0, Math.PI * 2);
          ctx.stroke();
        } else B.marker = null;
      }
      // Buildings and units back to front, so a unit behind a building is hidden by it.
      const sel = new Set(B.selected);
      const q = app.retro?.on ? quantize : null; // cached sprites are keyed on it, so P re-snaps them
      setQuantizer(q);
      const ents = [...B.sim.entities].sort((p, q) => (p.kind === "building" ? p.y + p.h / 2 : p.y) - (q.kind === "building" ? q.y + q.h / 2 : q.y));
      for (const e of ents) {
        // Enemy units show only while in sight; enemy buildings stay on the map once scouted.
        if (e.owner !== B.me && !(e.kind === "building" ? f.explored : f.visible)[g.cellAt(e.x, e.y)]) continue;
        if (e.owner !== B.me && e.kind === "building" && B.sim.tech.buildings[e.type]?.mine) continue; // enemy mines stay hidden
        const tsec = now / 1000, F = factionOf(B.factionOf[e.owner]);
        const an = B.effects.animOf(e.id, now);
        const byId = (id) => B.sim.entities.find((u) => u.id === id);
        const tgt = e.target ? byId(e.target) : null;
        const aim = tgt ? Math.atan2(tgt.y - e.y, tgt.x - e.x) : an.aim;
        if (e.kind === "building") {
          // Zoomed far out, buildings swell a little (up to 1.25x at 8 px/km, none from 20 up) about their footing,
          // so the base still reads next to the units' minimum size.
          const bk = 1 + 0.25 * Math.min(1, Math.max(0, (20 - cam.scale) / 12));
          const fx = g.ox + e.cx + e.w / 2, fy = g.oy + e.cy + e.h;
          if (bk > 1) { ctx.save(); ctx.translate(fx, fy); ctx.scale(bk, bk); ctx.translate(-fx, -fy); }
          if (!drawBuildingV(ctx, px / bk, tsec, e.type, g.ox + e.cx, g.oy + e.cy, e.w, e.h, F, { ...an, aim: aim ?? -0.4 + Math.sin(tsec * 0.4 + e.id) * 0.8, powered: e.powered }))
            drawBuilding(ctx, e, g, B.factionOf[e.owner], cam.scale, { quantize: q });
          if (bk > 1) ctx.restore();
          if (e.repairing && e.owner === B.me) drawWrench(ctx, e.x, g.oy + e.cy - 0.15, px, now, e.repairStalled);
          continue;
        }
        else {
          const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
          B.effects.note(e);
          const skin = Math.floor((((e.id * 2654435761) >>> 0) / 4294967296) * 8);
          const wet = !e.flies && B.sim.water?.[g.cellAt(x, y)];
          if (wet) drawWake(ctx, e, x, y, px, tsec);
          if (!drawUnitV(ctx, px, tsec, e, x, y, F, { ...an, aim, skin, wet })) drawUnit(ctx, e, x, y, B.factionOf[e.owner], px, now / 1000);
        }
      }
      for (const e of ents) {
        if (!sel.has(e.id)) continue;
        if (e.kind === "building") {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = px * 1.5;
          ctx.setLineDash([px * 6, px * 4]);
          ctx.strokeRect(g.ox + e.cx - 0.1, g.oy + e.cy - 0.1, e.w + 0.2, e.h + 0.2);
          ctx.setLineDash([]);
          if (e.rally) {
            ctx.strokeStyle = "rgba(120,255,150,.8)";
            ctx.beginPath();
            ctx.moveTo(e.x, e.y + e.h / 2);
            ctx.lineTo(e.rally[0], e.rally[1]);
            ctx.stroke();
            ctx.fillStyle = "#7dff9a";
            ctx.fillRect(e.rally[0] - px * 3, e.rally[1] - px * 3, px * 6, px * 6);
          }
        } else {
          const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
          drawSelection(ctx, e, x, y, px, Math.max(0, e.hp / e.maxHp));
        }
      }
      B.effects.drawOver(ctx, B.sim, now, px, (x, y) => f.visible[g.cellAt(x, y)] === 1, (x, y) => f.explored[g.cellAt(x, y)] === 1);
      drawTargets(ctx, now, px, a, f, g);
      // The inspected enemy: red corners and its health.
      const ins = B.inspect && B.sim.entities.find((e) => e.id === B.inspect);
      if (B.inspect && !ins) { B.inspect = null; showSel(); }
      if (ins && (ins.kind === "building" || f.visible[g.cellAt(ins.x, ins.y)])) {
        if (ins.kind === "building") {
          ctx.strokeStyle = "#ff4a3a"; ctx.lineWidth = px * 1.5; ctx.setLineDash([px * 6, px * 4]);
          ctx.strokeRect(g.ox + ins.cx - 0.1, g.oy + ins.cy - 0.1, ins.w + 0.2, ins.h + 0.2); ctx.setLineDash([]);
          const fr = Math.max(0, ins.hp / ins.maxHp), bw = ins.w + 0.2, bh = Math.max(px * 4, 0.08);
          ctx.fillStyle = "#000"; ctx.fillRect(g.ox + ins.cx - 0.1 - px, g.oy + ins.cy - 0.3 - px, bw + px * 2, bh + px * 2);
          ctx.fillStyle = fr > 0.5 ? "#36e05a" : fr > 0.25 ? "#ffc23a" : "#ff3a2a";
          ctx.fillRect(g.ox + ins.cx - 0.1, g.oy + ins.cy - 0.3, bw * fr, bh);
        } else {
          const ix = ins.px + (ins.x - ins.px) * a, iy = ins.py + (ins.y - ins.py) * a;
          drawSelection(ctx, ins, ix, iy, px, Math.max(0, ins.hp / ins.maxHp), "#ff4a3a");
        }
      }
      // The cold open's marker: a pulsing ring and chevron over the commander's war rig.
      if (B.demo) {
        const c = commanderUnit();
        if (c) {
          const x = c.px + (c.x - c.px) * a, y = c.py + (c.y - c.py) * a;
          const k = (now % 1000) / 1000;
          ctx.strokeStyle = `rgba(80,255,140,${1 - k})`;
          ctx.lineWidth = px * 3;
          ctx.beginPath();
          ctx.arc(x, y, px * (16 + k * 26), 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#5dff8a";
          const bob = Math.sin(now / 160) * px * 4;
          ctx.beginPath();
          ctx.moveTo(x, y - px * 22 + bob);
          ctx.lineTo(x - px * 9, y - px * 36 + bob);
          ctx.lineTo(x + px * 9, y - px * 36 + bob);
          ctx.closePath();
          ctx.fill();
        }
      }
      if (B.placing && B.mouse) {
        const def = B.sim.tech.buildings[B.placing];
        const [cx, cy] = placeCell(B.placing, B.mouse[0], B.mouse[1]);
        drawGhost(ctx, g, B.placing, def.size, cx, cy, B.sim.canPlace(B.me, B.placing, cx, cy).ok, B.factionOf[B.me], cam.scale, quantize);
      }
    },
  };
  /** Targeting: when you order an attack, red brackets snap onto the target from wide and lock on (then pulse while it
   * lives); whatever your selected units are shooting at keeps small red corners. Drawn over the units. */
  /** A unit in the sea: a foam ring that rolls around it, and a V of wake behind it when it moves. */
  function drawWake(ctx, e, x, y, px, t) {
    const r = Math.max(e.radius * 1.3, px * 10), ph = (t * 1.6 + e.id * 0.37) % 1;
    ctx.strokeStyle = `rgba(235,250,255,${(0.55 * (1 - ph)).toFixed(2)})`;
    ctx.lineWidth = Math.max(px * 1.5, r * 0.08);
    ctx.beginPath(); ctx.ellipse(x, y, r * (0.8 + ph * 0.6), r * (0.32 + ph * 0.24), 0, 0, Math.PI * 2); ctx.stroke();
    if (!e.moving) return;
    const d = e.dir || 0, bx = x - Math.cos(d) * r * 0.6, by = y - Math.sin(d) * r * 0.25;
    ctx.strokeStyle = "rgba(235,250,255,.6)"; ctx.lineWidth = Math.max(px * 1.2, r * 0.06);
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(bx, by);
      ctx.lineTo(bx - Math.cos(d + s * 0.45) * r * 1.8, by - Math.sin(d + s * 0.45) * r * 0.7); ctx.stroke();
    }
  }

  /** A repairing building's badge: a wrench on a green disc, blinking like Red Alert's (amber while stalled). */
  function drawWrench(ctx, x, y, px, now, stalled) {
    const ph = (now % 700) / 700;
    if (ph > 0.64) return; // a quick blink, mostly on: it reads as "working"
    const r = Math.max(px * 14, 0.26);
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${(0.7 * (1 - ph / 0.64)).toFixed(3)})`; ctx.lineWidth = px * 2;
    ctx.beginPath(); ctx.arc(x, y, r * (1 + ph * 1.1), 0, Math.PI * 2); ctx.stroke(); // a ring pulsing out
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = stalled ? "rgba(255,190,60,.95)" : "rgba(40,200,90,.95)";
    ctx.strokeStyle = "#000"; ctx.lineWidth = px * 1.5;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = "#fff";
    ctx.fillRect(-r * 0.12, -r * 0.15, r * 0.24, r * 0.85); // handle
    ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.34, 0, Math.PI * 2); ctx.fill(); // head
    ctx.fillStyle = stalled ? "rgba(255,190,60,1)" : "rgba(40,200,90,1)";
    ctx.fillRect(-r * 0.11, -r * 0.75, r * 0.22, r * 0.4); // the jaw's gap
    ctx.restore();
  }
  function drawTargets(ctx, now, px, a, f, g) {
    const byId = new Map(B.sim.entities.map((e) => [e.id, e]));
    const corners = (x, y, half, len, col, lw) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const cx = x + sx * half, cy = y + sy * half;
        ctx.moveTo(cx - sx * len, cy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx, cy - sy * len);
      }
      ctx.stroke();
    };
    const sizeOf = (t) => (t.kind === "building" ? Math.max(t.w, t.h) / 2 + 0.15 : Math.max(t.radius * 2.2, px * 17));
    const posOf = (t) => (t.kind === "building" ? [t.x, t.y] : [t.px + (t.x - t.px) * a, t.py + (t.y - t.py) * a]);
    // Held targets of the selection.
    // Health bars over every enemy your units are attacking (any of them, selected or not), and the one you just
    // ordered an attack on, so you can see the fight going your way.
    const fought = new Set();
    for (const u of B.sim.entities) if (u.owner === B.me && u.target) fought.add(u.target);
    if (B.lock) fought.add(B.lock.id);
    for (const id of fought) {
      const t = byId.get(id);
      if (!t || t.owner === B.me || t.id === B.inspect || t.hp <= 0) continue;
      if (t.kind === "building" ? !f.explored[g.cellAt(t.x, t.y)] : !f.visible[g.cellAt(t.x, t.y)]) continue;
      const fr = Math.max(0, t.hp / t.maxHp);
      const [x, y] = posOf(t);
      const bw = t.kind === "building" ? t.w + 0.2 : Math.max(t.radius * 2.2, px * 22), bh = Math.max(px * 4, t.kind === "building" ? 0.08 : 0);
      const bx = x - bw / 2, by = t.kind === "building" ? g.oy + t.cy - 0.3 : y - Math.max(t.radius * 1.4, px * 16) - bh;
      ctx.fillStyle = "#000"; ctx.fillRect(bx - px, by - px, bw + px * 2, bh + px * 2);
      ctx.fillStyle = fr > 0.5 ? "#36e05a" : fr > 0.25 ? "#ffc23a" : "#ff3a2a";
      ctx.fillRect(bx, by, bw * fr, bh);
    }
    const held = new Set();
    for (const id of B.selected) { const u = byId.get(id); if (u?.target) held.add(u.target); }
    for (const id of held) {
      const t = byId.get(id);
      if (!t || (t.kind !== "building" && !f.visible[g.cellAt(t.x, t.y)])) continue;
      const [x, y] = posOf(t);
      corners(x, y, sizeOf(t) * 0.8, sizeOf(t) * 0.3, "rgba(255,60,40,.8)", px * 2);
    }
    // The lock-on.
    const L = B.lock;
    if (!L) return;
    const t = byId.get(L.id);
    const age = (now - L.t0) / 1000;
    if (!t || age > 2.2) { B.lock = null; return; }
    const [x, y] = posOf(t);
    const s = sizeOf(t);
    const snap = Math.min(1, age / 0.28);
    const half = s * (1 + 2.2 * (1 - snap) ** 2);
    const blink = snap < 1 || Math.floor(age * 8) % 2 === 0;
    if (blink) {
      corners(x, y, half, s * 0.5, "rgba(0,0,0,.6)", px * 5); // a dark outline so it reads on any ground
      corners(x, y, half, s * 0.5, `rgba(255,40,30,${snap < 1 ? 0.5 + 0.5 * snap : 1})`, px * 3);
    }
    if (age < 0.45) { // the snap flash: a ring that bursts outwards as it locks
      ctx.strokeStyle = `rgba(255,90,60,${1 - age / 0.45})`;
      ctx.lineWidth = px * 2;
      ctx.beginPath();
      ctx.arc(x, y, s * (0.6 + age * 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (snap >= 1) {
      // Crosshair ticks and a slowly turning ring.
      ctx.strokeStyle = "rgba(255,70,50,.9)";
      ctx.lineWidth = px * 2;
      ctx.beginPath();
      ctx.arc(x, y, s * 0.55, age * 2, age * 2 + Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * s * 0.75, y + dy * s * 0.75); ctx.lineTo(x + dx * s * 1.1, y + dy * s * 1.1); }
      ctx.stroke();
    }
  }

  const fogOverlay = {
    id: "battle-fog",
    z: 60,
    draw(ctx, cam) {
      if (!B || B.hidden) return;
      // The cold open's dive: the shroud and the black beyond the map fade in as the camera closes on the battle.
      const fu = B.cinematic ? Math.min(1, Math.max(0, Math.log(cam.scale / 3.5) / Math.log(10 / 3.5))) : 1;
      const fade = fu * fu * (3 - 2 * fu); // the map stays bright through most of the dive, then hands over quickly
      if (fade <= 0) return;
      // While fading in (the dive), the shroud and the black beyond the map go onto one scratch layer at full strength,
      // overlapping a little, and that layer fades as one: two separate fades would leave a seam at the map's edge.
      const g0 = fade < 1 ? fogScratch(ctx) : ctx;
      g0.save();
      B.fog.draw(g0, B.sim.fog[B.me], B.sim.fogVersion, { dimmed: !B.cinematic }); // no dimming in the dive: it would show the map's edge
      // Beyond the battle map: black, as if the shroud ran on.
      const b = B.terrain.bounds, v = cam.view(), m = 1e3, o = fade < 1 ? 2 / cam.scale : 0;
      g0.fillStyle = "#000";
      g0.fillRect(v.x0 - m, v.y0 - m, b.x0 - v.x0 + m + o, v.y1 - v.y0 + 2 * m);
      g0.fillRect(b.x1 - o, v.y0 - m, v.x1 - b.x1 + m + o, v.y1 - v.y0 + 2 * m);
      g0.fillRect(b.x0, v.y0 - m, b.x1 - b.x0, b.y0 - v.y0 + m + o);
      g0.fillRect(b.x0, b.y1 - o, b.x1 - b.x0, v.y1 - b.y1 + m + o);
      g0.restore();
      if (g0 !== ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = fade;
        ctx.drawImage(g0.canvas, 0, 0);
        ctx.restore();
      }
    },
  };
  // Objective markers: where the mission wants you (a pulsing gold ring and its label), above the shroud, so a place
  // you have not seen yet still shows. mission.markers says where; targets ring the building itself.
  const markerOverlay = {
    id: "battle-markers",
    z: 65,
    draw(ctx, cam) {
      if (!B || B.hidden || B.cinematic || B.demo || !B.mission?.markers) return;
      const px = 1 / cam.scale, now = performance.now(), ph = (now % 1400) / 1400;
      const seenLabel = new Set();
      for (const m of B.mission.markers) {
        const r = Math.max(m.r, px * 14);
        ctx.save();
        ctx.lineWidth = px * 2.5;
        ctx.strokeStyle = "rgba(255,194,74,.95)";
        ctx.setLineDash([px * 10, px * 6]);
        ctx.lineDashOffset = -now * px * 0.02;
        ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(255,194,74,${(0.6 * (1 - ph)).toFixed(3)})`; ctx.lineWidth = px * 2;
        ctx.beginPath(); ctx.arc(m.x, m.y, r * (1 + ph * 0.5), 0, Math.PI * 2); ctx.stroke(); // a ring pulsing out
        const key = `${m.id}|${m.label}`;
        if (!m.target || !seenLabel.has(key)) { // one label per objective's targets is enough
          seenLabel.add(key);
          ctx.font = `700 ${px * 13}px Oswald, "Arial Narrow", sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "bottom";
          const t = m.label.toUpperCase(), y = m.y - r - px * 6;
          ctx.lineWidth = px * 3; ctx.strokeStyle = "rgba(0,0,0,.85)"; ctx.strokeText(t, m.x, y);
          ctx.fillStyle = "#ffc24a"; ctx.fillText(t, m.x, y);
        }
        ctx.restore();
      }
    },
  };
  const boxOverlay = {
    id: "battle-box",
    z: 120,
    space: "screen",
    draw(ctx) {
      if (!B?.box) return;
      const { x0, y0, x1, y1 } = B.box;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
      ctx.setLineDash([]);
    },
  };

  // --- loop ----------------------------------------------------------------------------------------------------------
  function loop(now) {
    if (!B) return;
    // Hidden (the cold open's free roam): the battle waits unseen. No simulation and no forced redraws, so the
    // strategic map runs as light as plain usaciv; it starts when it is shown.
    if (B.hidden) { B.last = now; B.raf = requestAnimationFrame(loop); return; }
    // The dive: the map's town labels and state names go once the camera closes in (they'd float over the battle).
    if (B.cinematic) {
      const far = app.cam.scale < 2.5;
      if (B.diveChrome !== far) { B.diveChrome = far; app.setMapChrome({ labels: far, banners: far, base: true }); }
    }
    pace(now);
    const dt = Math.min(0.25, (now - (B.last || now)) / 1000);
    B.last = now;
    if (!document.hidden && !B.paused) {
      B.acc += dt * (B.speed || 1);
      while (B.acc >= DT && !B.over) {
        stepping = true;
        B.sim.step();
        stepping = false;
        B.acc -= DT;
        B.effects.consume(B.sim, B.me, app.cam.view(), now, B.factionOf);
        callouts(B.sim.events, now);
        sounds(B.sim.events);
        for (const ev of B.sim.events) {
          if (ev.type === "objective") { say("Objective complete", now, "", 0); /* the panel shows which: a long objective would crowd the screen */ app.emit("objective", { scenario: B.scenario.id, text: ev.text }); }
          else if (ev.type === "core-online") { say("WARNING: the Core is online", now, "alarm", 0); B.rogue = true; }
          else if (ev.type === "static") app.emit("battle-static", { scenario: B.scenario.id });
        }
        const r = B.mission ? B.mission.result : B.sim.result;
        if (r && !B.over) { B.over = true; finish(B.mission ? { ...B.sim.result, mission: r } : r); }
      }
    }
    // Screen shake: nudge the map canvas a few pixels on heavy hits nearby.
    const [sx, sy] = B.effects.shakeOffset();
    mapCanvas.style.transform = sx || sy ? `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)` : "";
    // The sidebar and meters: five times a second is plenty.
    if (now - (B.uiAt || 0) > 200) {
      B.uiAt = now;
      const P = B.sim.players[B.me];
      sidebar.update(B);
      sidebar.drawRadar(B);
      document.body.classList.toggle("battle-storm", !!B.sim.storm); // the rain follows the sim's weather
      if (B.inspect) showSel(); // the inspected enemy's health, live
      setHud("credits", Math.floor(P.credits).toLocaleString("en-AU"));
      setHud("power", `${P.power.supply}/${P.power.demand} MW`);
      setHud("compute", `${Math.floor(P.compute)} PF`);
      const cd = B.mission?.countdown;
      // The clock says what it counts down to, in the mission's own words ("Core Zero node", "Lease due", "Dawn").
      setHud("core", cd ? `${Math.floor(cd.left / 60)}:${String(Math.floor(cd.left % 60)).padStart(2, "0")}` : B.rogue ? "ONLINE" : null, cd?.label || null);
      updateMission(now);
      checkRally(now);
      if (P.power.ratio < 1 && !B.lowPower && !B.demo && !B.rogue) { say("Insufficient power", now, "warn"); app.campaign?.music?.sfx?.("powerdown", 0.9); }
      B.lowPower = P.power.ratio < 1;
      // Selected units that died or deployed drop out of the selection.
      const live = alive();
      if (B.selected.some((id) => !live.has(id))) select(B.selected.filter((id) => live.has(id)));
    }
    app.requestDraw();
    // Idle moments (the camera still): paint the terrain tiles around the view, so scrolling lands on painted ground.
    if (!B.warmQueued && !app.cam.moving && !app.cam.flight && !B.cinematic && now - (B.warmAt || 0) > 400) {
      B.warmQueued = true;
      const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 4 }), 30));
      idle((dl) => {
        if (!B) return;
        B.warmQueued = false;
        B.warmAt = performance.now();
        if (app.cam.moving) return;
        const done = B.terrain.warmAround(app.cam.view(), app.cam.scale, Math.max(1, Math.min(6, dl.timeRemaining() - 1)));
        if (done) B.warmAt = performance.now() + 2000; // all painted: look again in a couple of seconds
      });
    }
    B.raf = requestAnimationFrame(loop);
  }

  // --- the mode ------------------------------------------------------------------------------------------------------
  let removers = [];
  const fitScale = () => {
    const b = B.terrain.bounds;
    return Math.min((app.cam.w - sideW()) / (b.x1 - b.x0), (app.cam.h - 80) / (b.y1 - b.y0));
  };
  /** The battle's opening view: the scenario's camera cell and zoom, left of the sidebar. */
  function startView() {
    const scale = Math.min(MAX_SCALE, Math.max(fitScale(), B.scenario.camera?.scale || 32));
    return { x: B.base[0] + sideW() / 2 / scale, y: B.base[1], scale };
  }
  /** Clamp the camera to the battle map and hide the strategic map's chrome. */
  function frameBattle() {
    app.cam.bounds = B.terrain.bounds;
    app.cam.limits = { min: fitScale(), max: MAX_SCALE };
    app.cam.insets = { right: sideW() };
    app.setMapChrome({ labels: false, banners: false, base: false }); // the battle covers the map: don't paint it underneath
    document.body.classList.add("in-battle");
    // A phone or tablet renders the battle at 2x at most (an iPhone's 3x triples the canvas memory iOS lets a page use).
    const touch = (() => { try { return matchMedia("(pointer: coarse)").matches; } catch { return false; } })();
    app.setPixelRatioCap(Math.min(+localStorage.getItem(RES_KEY) || Infinity, touch ? 2 : Infinity));
  }
  /** Adaptive resolution: if frames run slow (mean over ~2 s above 24 ms), drop the canvas from Retina 2x to 1.5x,
   *  then 1x; the step is remembered for the next battle. Throttled or hidden frames (> 250 ms) don't count, and nor
   *  does a steady 30 fps: that is the browser's cap (Chrome's Energy Saver on battery), which resolution can't help. */
  function pace(now) {
    const d = now - (B.paceLast || now);
    B.paceLast = now;
    if (d <= 0 || d > 250 || document.hidden) return;
    (B.frames ||= []).push(d);
    if (B.frames.length < 120) return;
    const mean = B.frames.reduce((a, b) => a + b, 0) / B.frames.length; // the mean, so stutter counts too
    const sorted = B.frames.sort((a, b) => a - b), med = sorted[sorted.length >> 1], p90 = sorted[Math.floor(sorted.length * 0.9)];
    B.frames = [];
    if (Math.abs(med - 1000 / 30) < 2.5 && p90 - med < 4) return; // capped at a steady 30 fps: not our slowness
    const r = app.pixelRatio();
    if (mean > 24 && r > 1) {
      const next = r > 1.5 ? 1.5 : 1;
      try { localStorage.setItem(RES_KEY, String(next)); } catch {}
      app.setPixelRatioCap(next);
    }
  }
  async function enter(params) {
    const id = params?.scenario || DEFAULT_SCENARIO;
    // Story text follows the side the player chose (save.side; the campaign extension knows it): "_bad" variants.
    const scenario = withSide(await getJSON(`data/scenarios/${id}.json`), app.campaign?.side?.());
    const [map, unitTypes, techtree] = await Promise.all([
      getJSON(`data/tactical/${scenario.map}.json`), getJSON("data/units.json"), getJSON("data/techtree.json"),
      loadSprites(),
    ]);
    if (app.mode !== "battle") return; // left while loading
    const sim = createSim({ map, unitTypes, scenario, seed: scenario.seed ?? 1, techtree });
    for (const p of scenario.players) if (p.ai && (!p.human || p.autopilot)) sim.addController(createAI(sim, p.id, p.ai).tick);
    const g = sim.grid;
    const me = (scenario.players.find((p) => p.human) || scenario.players[0]).id;
    const mission = scenario.mission ? createMission(sim, scenario.mission, { me }) : null;
    if (mission) sim.addController(mission.tick);
    // Saves: the sim is deterministic, so a save is the player's orders (tick-stamped) and the tick reached. Orders
    // issued outside sim.step are the player's (the AI's and the mission's come from controllers inside it).
    const rawIssue = sim.issue.bind(sim), log = [];
    sim.issue = (cmd) => { const c = rawIssue(cmd); if (!stepping) log.push({ at: sim.tick, cmd: structuredClone(cmd) }); return c; };
    let restored = null;
    if (params?.load) {
      restored = await replay(sim, rawIssue, params.load, log);
      if (app.mode !== "battle") return;
    }
    const start = scenario.camera?.cell || [g.W / 2, g.H / 2];
    B = {
      scenario, sim, me, selected: [], groups: createGroups(), acc: 0, last: 0, box: null, ptr: null, marker: null,
      placing: null, mouse: null, terrain: createTerrain(g), fog: createFog(g), effects: createEffects(), said: {}, over: false,
      factionOf: Object.fromEntries(scenario.players.map((p) => [p.id, p.faction])),
      base: [g.ox + start[0], g.oy + start[1]],
      mission, demo: sim.players[me].autopilot === true, paused: false, tip: 0, tipsFrom: performance.now(), ordered: false, trained: 0, lossesFrom: 0, rogue: false,
      log,
    };
    B.terrain.onPaint = () => app.invalidate(); // a queued terrain tile is in: refresh the cached view
    B.restored = restored ? !!restored.ok : null; // a loaded game: did the replay land on the saved state exactly?
    if (restored) { // a loaded game: no tutorial replay, the player has command
      B.tip = restored.tip ?? 0;
      B.tipsFrom = -1e9;
      B.ordered = true;
      if (!restored.ok) app.ui.toast("This save is from an older version of the game: it may not match exactly");
    }
    B.cinematic = !!params?.cinematic && !params?.load;
    B.hidden = !!params?.hidden;
    document.body.classList.toggle("battle-cinematic", B.cinematic); // the top bar's battle numbers wait for the landing
    B.diveChrome = null;
    if (B.cinematic) app.cam.limits = { min: 0.05, max: MAX_SCALE }; // one zoom range, Australia to the war rig
    else frameBattle();
    app.panels.close();
    removers = [
      app.registerStaticLayer(terrainLayer),
      app.registerOverlay(fogOverlay),
      app.registerOverlay(worldOverlay),
      app.registerOverlay(markerOverlay),
      app.registerOverlay(boxOverlay),
      app.on("searchpick", searchPick),
    ];
    app.setInputHook(onInput);
    hud.hidden = B.demo || B.cinematic; if (hud.hidden) camHint.hidden = true; else showCamHint();
    if (!B.demo && !B.cinematic) sidebar.show(B);
    demoEl.hidden = !B.demo || B.cinematic;
    missionSig = "";
    setSpeed(1);
    app.lockCamera?.(!B.hidden && !!B.cinematic); // the intro's flight owns the camera; once it lands (the demo) it is the player's
    showSel();
    if (!B.cinematic) {
      app.cam.stop();
      const v = startView();
      app.cam.scale = v.scale;
      app.cam.x = v.x;
      app.cam.y = v.y;
      app.cam.clamp();
      app.moved();
    }
    if (!B.demo && !B.cinematic && !B.hidden && !restored) rally(1500); // a loaded game has heard it already
    B.raf = requestAnimationFrame(loop);
    app.emit("battle", { started: true, scenario: id });
  }
  function exit() {
    document.body.classList.remove("battle-cinematic");
    if (B) cancelAnimationFrame(B.raf);
    app.lockCamera?.(false);
    if (B?.paused) app.emit("pause", { on: false });
    const terrain = B?.terrain;
    B = null;
    for (const r of removers) r?.();
    removers = [];
    terrain?.dispose(); // its layer is gone: hand the tiles' memory back now (iOS caps canvas memory per page)
    app.setInputHook(null);
    app.cam.bounds = null;
    app.cam.limits = null;
    app.cam.insets = null;
    app.setMapChrome({ labels: true, banners: true });
    app.setPixelRatioCap(Infinity);
    document.body.classList.remove("in-battle", "repair-mode", "battle-storm");
    hud.hidden = true; camHint.hidden = true; selChip.textContent = "";
    sidebar.hide();
    callout.hidden = true;
    radioEl.hidden = true;
    resultEl.hidden = true;
    missionEl.hidden = true;
    demoEl.hidden = true;
    tipHead?.destroy();
    tipHead = null;
    lastTip = "";
    mapCanvas.style.transform = "";
    for (const k of ["credits", "power", "compute", "core"]) setHud(k, null);
    app.home();
  }
  app.registerMode("battle", {
    enter: (p) => { enter(p).catch((err) => { console.error("battle failed to start", err); app.ui.toast("Battle failed to load"); app.setMode(null); }); },
    exit,
    onEscape: () => {
      if (B?.paused) { openMenu(); return true; } // the menu is open over the battle: Esc closes it
      if (B?.repairMode) { setRepairMode(false); return true; }
      if (B?.placing) { B.placing = null; app.requestDraw(); return true; }
      if (B?.selected.length) { select([]); return true; } // Esc clears the selection first
      openMenu(); // and otherwise opens the main menu over the battle
      return true;
    },
  });
  app.hash.register("battle", {
    // The cold open's battle stays out of the URL while it is hidden (free roam) or flying in: a reload then is a bare
    // link and plays the cold open again from the start, instead of opening the battle under a stuck intro.
    get: () => (app.mode === "battle" && !B?.hidden && !B?.cinematic ? (app.modeParams?.scenario || DEFAULT_SCENARIO) : null),
    set: (v) => {
      if (v && app.mode !== "battle") app.setMode("battle", { scenario: v });
      else if (!v && app.mode === "battle") app.setMode(null);
    },
  });
  window.addEventListener("keydown", onKey);

  // Debug and test handle.
  app.battle = {
    get sim() { return B?.sim || null; },
    get selected() { return B ? [...B.selected] : []; },
    get placing() { return B?.placing || null; },
    select: (ids) => B && select(ids),
    get mission() { return B?.mission || null; },
    get demo() { return !!B?.demo; },
    get paused() { return !!B?.paused; },
    /** A save of the running battle (null in the demo, a cinematic or once it is over); see snapshot(). */
    snapshot: () => snapshot(),
    get tick() { return B?.sim.tick ?? 0; },
    /** After loading a save: true when the replay matched the saved state exactly, false if not, null if not loaded. */
    get restored() { return B?.restored ?? null; },
    get tipTalking() { return !!tipHead?.talking; },
    /** Pause or resume the battle (the main menu pauses it). */
    pause(on) { if (B) setPaused(on); },
    takeOver: () => B && takeOver(commanderUnit()),
    // The cold open (campaign/intro.js): a battle entered with {cinematic, hidden} runs unseen, then shows, while the
    // camera dives from Australia; endCinematic() hands the camera and the screen to the battle.
    get cinematic() { return !!B?.cinematic; },
    get startView() { return B ? startView() : null; },
    get terrain() { return B?.terrain || null; },
    show() { if (B) { B.hidden = false; app.lockCamera?.(!!B.cinematic); app.invalidate(); } },
    endCinematic() {
      if (!B?.cinematic) return;
      B.cinematic = false;
      document.body.classList.remove("battle-cinematic");
      B.hidden = false;
      frameBattle();
      app.cam.clamp();
      demoEl.hidden = !B.demo;
      hud.hidden = B.demo; if (hud.hidden) camHint.hidden = true; else showCamHint();
      if (!B.demo) sidebar.show(B);
      app.lockCamera?.(false); // landed: look around freely, then click the war rig to take command
      app.invalidate();
    },
    command: (x, y) => B && command(x, y),
  };
}
