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
const CAPTIONS = [ // the premise, one line per layer of the dive (about two seconds each)
  [0.02, "2036 · AN OFFSHORE AI RUNS WORLD TRADE. IT CRASHES IT. THE SHIPS STOP."],
  [0.22, "AUSTRALIA SOLD ITS DIRT AND BOUGHT BACK EVERYTHING ELSE. THE LIGHTS GO OUT."],
  [0.42, "2045 · EVERYONE IS RACING TO BUILD THE NEXT ONE: A CARBONITE MYTHIC"],
  [0.6, "THE IRON COMPACT SHIPS THE DIRT. THE COLLECTIVE MAKES THINGS."],
  [0.78, "LIVE FEED · PILBARA · THE COLLECTIVE STORMS THE COMPACT'S LAST TOWER"],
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
  // the calm theme playing until the strike, then the thriller from its top.
  const black = document.createElement("div");
  black.className = "intro-black";
  body.append(black);
  // The bait has its own music: a calm, pleasant board-game map theme (the strike kills it with a tape-stop).
  music?.setLevel?.(undefined, 0); // full level again (a New game comes here with the battle's lower level still set)
  music?.restart("calm", { fadeIn: 2 });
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

  /** The Carbonite Mythic hits Australia: a targeting lock with beeps and a heartbeat, then a white-out, a shockwave across the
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
    music?.tapeStop?.(0.9);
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

    // The strike: a red lock on the Pilbara, then the hit. (Any key or click before this unlocks the browser's audio.)
    stage = "strike";
    music?.ensure?.();
    const to0 = app.battle.startView, target = [to0.x, to0.y];
    await strike(target);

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
    let next = 0, holo = false;
    while (cam.flight && !skip) {
      const f = (performance.now() - t0) / DIVE_MS;
      while (next < CAPTIONS.length && f >= CAPTIONS[next][0]) say(CAPTIONS[next++][1]);
      if (!holo && f > 0.2) { holo = true; app.ui.setMapToggle("hologram", true); glitch(180); }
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
