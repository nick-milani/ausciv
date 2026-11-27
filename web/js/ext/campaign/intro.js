// The cold open (M5), a bait and switch in one continuous camera move.
//
//   0 s     It looks like plain usaciv with Australia: the whole continent, "★ Australia", no hologram, no 90s
//           palette, no game readouts. The prologue's battle is already running, unseen (battle mode with
//           {cinematic, hidden}), and its terrain tiles are painted in idle time, so nothing is painted mid-flight.
//   4.5 s   (or the first touch) The signal glitches, the score fades in, and the camera
//           flies one smooth path from the continent down to the commander's war rig (the camera's van Wijk zoom
//           path, no limits on the way), switching the engine's layers on with captions; the battle's shroud fades
//           in as it closes. On landing the battle takes the camera: "Click the war rig to take command".
//
// A key or click during the dive lands it at once.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DIVE_MS = 10000; // the dive: steady, and nothing the player does skips or speeds it
const STRIKE_ZOOM = 6; // the strike's view: the Pilbara filling the screen, the target in the middle (× the home zoom)
// How Australia got here: a timeline card the player reads at their own pace, after the strike on Australia, before the dive.
const TIMELINE = [
  ["2036", "Core Zero, the AI trusted with world trade, goes rogue. Every port on Earth stops."],
  ["Within a month", "Australia only ever sold dirt and bought the rest back. Now: no fuel, no medicine, no light."],
  ["The years after", "The cities go dark. The outback belongs to the warlords."],
  ["2045", "Core Zero pays the Iron Compact's warlords to ship Australia out by the tonne. The Collective dreams of Australia's own technology, and destiny."],
  ["Today", "Live from the Pilbara: the Collective storms the Compact's last tower."],
];
const CAPTIONS = [[0.55, "LIVE FEED · PILBARA · THE COLLECTIVE STORMS THE COMPACT'S LAST TOWER"]]; // during the dive

import { villain } from "../../ui/villain.js";
import { forTouch } from "../../format.js";


export function playIntro(app, { music, startBattle }) {
  const body = document.body;
  const born = performance.now(); // the target's clock starts with the page, not when the hidden battle is ready
  const brand = document.querySelector(".brand");
  const brandHTML = brand?.innerHTML;
  const toggles = Object.fromEntries((app.ui.mapToggles?.() || []).map((t) => [t.id, t.on]));
  let stage = "fake", wake = null;

  body.classList.add("intro-fake");
  // The disguise: the top left reads "Australia" in the plain map's own style, as usaciv's read "United States";
  // when the game reveals itself the AUSCIV logo glitches in (brand-max, style.css).
  if (brand) brand.innerHTML = '<span class="brand-emblem" aria-hidden="true">★</span><span class="brand-text">Australia</span>';
  app.ui.setMapToggle("hologram", false);
  app.ui.setMapToggle("retro", false);
  // Every time: from black, on the whole continent at the furthest zoom (no flight out from wherever we were), in
  // silence until the player clicks the target; then the thriller from its top.
  const black = document.createElement("div");
  black.className = "intro-black";
  body.append(black);
  music?.setLevel?.(undefined, 0); // full level again (a New game comes here with the battle's lower level still set)
  music?.stop?.({ fadeOut: 0.3 }); // free roam is silent: the score starts with the click on the target
  app.home();
  const c = app.cam;
  if (c.flight) { c.x = c.flight.x1; c.y = c.flight.y1; c.scale = c.flight.s1; c.stop(); }
  app.requestDraw();
  requestAnimationFrame(() => requestAnimationFrame(() => black.classList.add("out")));
  setTimeout(() => black.remove(), 2600);

  const cap = document.createElement("div");
  cap.className = "intro-caption";
  cap.setAttribute("aria-live", "polite");
  body.append(cap);

  // Everyone gets the same cold open: no input moves the camera, skips or hurries it. Clicks, keys, scrolls and drags
  // are swallowed until the dive lands (browser shortcuts with Cmd/Ctrl/Alt still work; the first click still counts
  // as the gesture that lets the browser play sound, since the campaign's listener sees it first).
  function onInput(e) {
    if (stage === "fake") return; // the bait: the map is the player's to explore until they click the red target
    if (e.target?.closest?.(".intro-timeline")) return; // the timeline card takes its own clicks and keys
    if (e.type === "keydown" && (e.metaKey || e.ctrlKey || e.altKey)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  const BLOCK = ["pointerdown", "pointermove", "pointerup", "click", "dblclick", "contextmenu", "wheel", "keydown", "keyup", "touchstart", "touchmove"];
  for (const t of BLOCK) window.addEventListener(t, onInput, { capture: true, passive: false });
  const wait = (ms) => new Promise((r) => {
    const t = setTimeout(() => { wake = null; r(); }, ms);
    wake = () => { clearTimeout(t); wake = null; r(); };
  });

  let capTimer = 0;
  function say(text) {
    cap.classList.add("on");
    let n = 0;
    clearInterval(capTimer);
    capTimer = setInterval(() => { cap.textContent = text.slice(0, ++n); if (n >= text.length) clearInterval(capTimer); }, 10);
  }
  const glitch = (ms = 380) => { body.classList.add("intro-glitch"); setTimeout(() => body.classList.remove("intro-glitch"), ms); };

  /** Core Zero hits Australia: a targeting lock with beeps and a heartbeat, then a white-out, a shockwave across the
   * continent, the map shaking and tearing, the blast, debris, an EMP crackle and an air-raid siren. */
  async function strike([tx, ty]) {
    const t0 = performance.now();
    let hitAt = Infinity;
    const overlay = {
      id: "intro-strike",
      z: 125,
      draw(ctx, cam) {
        const now = performance.now(), px = 1 / cam.scale;
        const lock = (now - t0) / 1000;
        if (now < hitAt + 200) {
          // The reticle: closing brackets, a turning ring, a pulse.
          const close = Math.min(1, lock / 1.2), R = px * (120 - close * 80);
          const blink = Math.floor(lock * (4 + lock * 8)) % 2 === 0;
          ctx.strokeStyle = `rgba(255,40,40,${blink ? 1 : 0.55})`;
          ctx.lineWidth = px * 3;
          ctx.beginPath(); ctx.arc(tx, ty, R, lock * 3, lock * 3 + Math.PI * 1.5); ctx.stroke();
          ctx.lineWidth = px * 4;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const cx = tx + sx * R * 1.3, cy = ty + sy * R * 1.3, L = R * 0.5;
            ctx.beginPath(); ctx.moveTo(cx - sx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy - sy * L); ctx.stroke();
          }
          ctx.beginPath();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(tx + dx * R * 0.35, ty + dy * R * 0.35); ctx.lineTo(tx + dx * R * 0.9, ty + dy * R * 0.9); }
          ctx.stroke();
          const pulse = (lock * 2) % 1;
          ctx.strokeStyle = `rgba(255,60,60,${1 - pulse})`; ctx.lineWidth = px * 2;
          ctx.beginPath(); ctx.arc(tx, ty, R * (0.4 + pulse * 1.6), 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = "#ff3030"; ctx.beginPath(); ctx.arc(tx, ty, px * 4, 0, Math.PI * 2); ctx.fill();
        }
        if (now >= hitAt) {
          // The shockwave: two bright rings racing out across the continent, and a scorch at ground zero.
          const a = (now - hitAt) / 1000;
          for (const [d, col] of [[0, "255,240,220"], [0.18, "255,90,200"]]) {
            const k = a - d;
            if (k <= 0 || k > 1.9) continue;
            const r = 3200 * (1 - (1 - k / 1.9) ** 3);
            ctx.strokeStyle = `rgba(${col},${0.9 * (1 - k / 1.9)})`;
            ctx.lineWidth = Math.max(px * 6, r * 0.03);
            ctx.beginPath(); ctx.arc(tx, ty, r, 0, Math.PI * 2); ctx.stroke();
          }
          const scorch = ctx.createRadialGradient(tx, ty, 0, tx, ty, 260);
          scorch.addColorStop(0, `rgba(255,230,180,${Math.max(0, 0.9 - a * 0.4)})`);
          scorch.addColorStop(0.3, `rgba(255,80,40,${Math.max(0, 0.6 - a * 0.2)})`);
          scorch.addColorStop(1, "rgba(80,0,40,0)");
          ctx.fillStyle = scorch; ctx.fillRect(tx - 260, ty - 260, 520, 520);
        }
        app.requestDraw();
      },
    };
    const remove = app.registerOverlay(overlay);
    music?.cine?.("heartbeat");
    music?.cine?.("lockon");
    await sleep(1450);
    // The hit.
    hitAt = performance.now();
    music?.cine?.("impact");
    setTimeout(() => music?.cine?.("emp"), 180);
    const flash = document.createElement("div");
    flash.className = "intro-flash";
    body.append(flash);
    setTimeout(() => flash.remove(), 1400);
    body.classList.add("intro-shake");
    setTimeout(() => body.classList.remove("intro-shake"), 1100);
    glitch(1100);
    await sleep(900);
    music?.cine?.("siren");
    await sleep(600);
    setTimeout(() => remove?.(), 2500); // the rings finish while the dive starts
  }

  /** The red target on the Pilbara (a DOM button that follows the map), a banner, and a promise that resolves on click.
   *  Nothing shows at first: CTA_AFTER ms after the page loads (or as soon as the battle is ready, if later) the target fades in,
   *  and the banner slides up a few seconds after it. */
  const CTA_AFTER = 2000, BANNER_AFTER = 2000;
  function callToAction([tx, ty]) {
    return new Promise((resolve) => {
      const el = document.createElement("button");
      el.className = "intro-target";
      el.setAttribute("aria-label", "Something is happening in the Pilbara: click to see");
      el.innerHTML = `<i></i><i></i><b></b><span>Pilbara: incoming</span>`;
      const banner = document.createElement("div");
      banner.className = "intro-cta";
      banner.innerHTML = `<span class="live">LIVE</span> Something is happening in the Pilbara. <b>${forTouch("Click the red target.")}</b><button class="cta-x" aria-label="Close the banner" title="Close">×</button>`;
      el.classList.add("waiting");
      banner.classList.add("waiting");
      body.append(el, banner);
      const wait = Math.max(0, CTA_AFTER - (performance.now() - born));
      const t1 = setTimeout(() => el.classList.remove("waiting"), wait);
      const t2 = setTimeout(() => banner.classList.remove("waiting"), wait + BANNER_AFTER);
      let raf = 0;
      const follow = () => {
        const [sx, sy] = app.cam.toScreen(tx, ty);
        el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
        raf = requestAnimationFrame(follow);
      };
      follow();
      const go = (e) => {
        e.preventDefault(); e.stopPropagation();
        cancelAnimationFrame(raf);
        clearTimeout(t1); clearTimeout(t2);
        el.classList.add("hit"); banner.remove();
        setTimeout(() => el.remove(), 400);
        resolve();
      };
      el.addEventListener("click", go);
      banner.addEventListener("click", go);
      // The banner's ×: put it away and keep exploring; the red target stays on the map.
      banner.querySelector(".cta-x").addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        clearTimeout(t2);
        banner.classList.add("waiting");
        setTimeout(() => banner.remove(), 900);
      });
    });
  }

  /** The timeline card: how Australia got here, the entries fading in one by one, and a button to go. */
  function timeline() {
    return new Promise((resolve) => {
      const el = document.createElement("div");
      el.className = "intro-timeline";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "The Day the Ships Stopped");
      el.innerHTML = `<div class="it-card"><p class="it-kicker"><i class="rec"></i>REC · Recovered archive footage · 2036 → today</p>
        <h2>The Day the Ships Stopped</h2><ol>${TIMELINE.map(([when, what], k) =>
        `<li style="animation-delay:${0.3 + k * 0.7}s"><b>${when}</b><span>${villain(what)}</span></li>`).join("")}</ol>
        <button class="btn primary it-go" style="animation-delay:${0.3 + TIMELINE.length * 0.7}s">Go to the Pilbara</button></div>`;
      body.append(el);
      const go = el.querySelector(".it-go");
      setTimeout(() => go.focus(), (0.3 + TIMELINE.length * 0.7) * 1000);
      const done = () => { el.classList.add("out"); setTimeout(() => el.remove(), 400); resolve(); };
      go.addEventListener("click", done);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); done(); } });
    });
  }

  async function run() {
    // The battle starts now, unseen; its tiles are painted while the bait is on screen.
    const ready = startBattle();
    let warmed = false, hurry = false, kick = () => {};
    ready.then(() => {
      // Paint the battle's tiles in idle moments only, a few ms at a time, and never while the player pans or zooms.
      const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 4 }), 50));
      const step = (dl) => {
        if (!app.battle?.terrain || warmed) return;
        if (hurry) { warmed = app.battle.terrain.warm(10); if (!warmed) setTimeout(step, 16); return; } // clicked: finish now
        if (app.cam.moving || app.cam.flight || (app.sinceMove?.() ?? 1e9) < 400) { setTimeout(() => idle(step), 200); return; }
        warmed = app.battle.terrain.warm(Math.max(1, Math.min(6, (dl?.timeRemaining?.() ?? 4) - 1)));
        if (!warmed) idle(step);
      };
      kick = () => { hurry = true; step(); };
      step();
    });
    await ready;
    const to0 = app.battle.startView, target = [to0.x, to0.y];
    // While the player explores, paint the strategic map's sprites for every zoom the dive will pass through, so the
    // dive never stops to build them (it follows camera.js's direct path; past zoom 12 the shroud covers the map).
    // The strike's view is the same for everyone, wherever they wandered: the target in the middle, the Pilbara around it.
    let strikeView;
    {
      const c = app.cam, keep = { x: c.x, y: c.y, s: c.scale };
      app.home();
      c.x = target[0]; c.y = target[1]; c.scale *= STRIKE_ZOOM;
      c.clamp();
      strikeView = { x: c.x, y: c.y, s: c.scale };
      const s0 = c.scale, x0 = c.x, y0 = c.y, s1 = to0.scale;
      c.x = keep.x; c.y = keep.y; c.scale = keep.s;
      const views = [];
      for (let s = s0; s <= Math.min(12, s1); s *= 1.19) {
        const k = (1 - s0 / s) / (1 - s0 / s1);
        views.push({ x: x0 + (to0.x - x0) * k, y: y0 + (to0.y - y0) * k, s });
      }
      app.warmPath?.(views);
    }
    // The bait: plain usaciv, free to explore, with one thing out of place: a red target pulsing on the Pilbara and a
    // call to action. Nothing happens until the player clicks it.
    await callToAction(target);
    kick(); // the player is on their way: paint the rest of the battle map at full speed

    // The strike: from here on the intro owns the screen. The click is the music's cue (the dramatic score from its top,
    // through the dive); the continent, the lock and the hit, then the timeline card (read at the player's own pace), then the dive.
    stage = "strike";
    music?.ensure?.();
    music?.restart("intro", { fadeIn: 0.4 });
    app.panels?.close?.();
    app.selectCity?.(null);
    const c0 = app.cam;
    c0.stop();
    c0.flyTo(strikeView.x, strikeView.y, strikeView.s, 3200, { maxStep: 1 / 30 }); // over to the Pilbara at once, slow enough to follow
    while (c0.flight) await sleep(30);
    for (let k = 0; k < 120 && !warmed; k++) await sleep(25); // a slow machine finishes the battle's tiles (under the flight) first
    await strike(target);
    await sleep(1400); // a beat on the smoking Pilbara before the archive card
    await timeline(); // the lore, after Australia is hit and before the dive, read at the player's own pace

    // The switch.
    stage = "dive";
    glitch(650);
    await sleep(320);
    body.classList.remove("intro-fake");
    if (brand) { brand.innerHTML = brandHTML; brand.classList.add("brand-reveal"); setTimeout(() => brand.classList.remove("brand-reveal"), 1400); }
    app.battle.show();

    // One flight, the whole way down, ending on the commander's war rig (the one the banner says to click).
    const sv = app.battle.startView, rig = app.battle.sim?.entities.find((e) => e.tag === "commander" && e.hp > 0);
    const to = rig ? { x: rig.x, y: rig.y, scale: sv.scale } : sv;
    const cam = app.cam;
    cam.stop();
    // A straight dive at a steady zoom rate. It runs on frames, not the clock: a slow frame slows it (at most 1/30 s a
    // frame) instead of jumping it ahead, so it is always seen whole.
    cam.flyTo(to.x, to.y, to.scale, DIVE_MS, { direct: true, maxStep: 1 / 30 });
    let next = 0, holo = false;
    while (cam.flight) {
      const f = cam.flight.t;
      while (next < CAPTIONS.length && f >= CAPTIONS[next][0]) say(CAPTIONS[next++][1]);
      if (!holo && f > 0.2) { holo = true; app.ui.setMapToggle("hologram", true); glitch(180); }
      if (rig && rig.hp > 0 && cam.flight) { cam.flight.x1 = rig.x; cam.flight.y1 = rig.y; } // the rig drives on: land on it
      app.requestDraw();
      await sleep(50);
    }
  }

  return run().then(() => {
    stage = "done";
    for (const t of BLOCK) window.removeEventListener(t, onInput, { capture: true });
    clearInterval(capTimer);
    body.classList.remove("intro-fake");
    if (brand && brand.innerHTML !== brandHTML) brand.innerHTML = brandHTML;
    for (const id of ["hologram", "retro"]) app.ui.setMapToggle(id, toggles[id] !== false);
    cap.classList.remove("on"); // gone before the demo's "click the war rig" banner takes the same spot
    app.battle?.endCinematic();
    app.moved();
    music?.setLevel(0.4, 3); // the first mission starts: the score sits under the battle
    setTimeout(() => cap.remove(), 1800);
  });
}
