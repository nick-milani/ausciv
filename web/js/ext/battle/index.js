// Battle mode: a mission's 1 km battle map on the same canvas and camera, with the RTS on top (M2: movement).
//
//   #battle=<scenario id> opens it (and the "Battle" top-bar button opens the test scenario). Esc clears the
//   selection; the HUD's Exit button returns to the strategic map.
//
// Controls (spec "Combat: C&C excitement, simple controls"):
//   left click a unit = select (Shift adds or removes) · left drag = box select · left click ground = deselect
//   right click = the smart command (move here; on an enemy, move to it: combat arrives in M4)
//   right or middle drag, arrow keys / WASD, or the minimap = scroll · wheel = zoom
//   Ctrl+1–9 = set a control group, 1–9 = select it (press twice to centre on it)
//   E or "Army" = every combat unit · R or "Defend base" = all back to the base · G or "Stop"
//   Touch: tap a unit to select, tap the ground to send the selection there, drag to scroll.
//
// The simulation (web/js/game/sim.js) runs at 20 ticks a second in a fixed-step loop; units are drawn every frame,
// interpolated between ticks. Terrain is a static layer (cached map), so it passes through the 90s palette.
import { createSim, DT } from "../../game/sim.js";
import { boxSelect, pickUnit, mergeSelection, createGroups } from "../../game/select.js";
import { createTerrain } from "./terrain.js";
import { createFog } from "./fog.js";
import { drawUnit, drawSelection } from "./units.js";

const MAX_SCALE = 56; // css px per km at full zoom: a 1 km cell is big enough to see and click
const DEFAULT_SCENARIO = "m2-test";

async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

export function install(app) {
  let B = null; // the running battle, or null

  // --- HUD -----------------------------------------------------------------------------------------------------------
  const hud = document.createElement("div");
  hud.id = "battle-hud";
  hud.className = "panel battle-hud";
  hud.hidden = true;
  hud.innerHTML = `
    <button class="btn" data-act="army" title="Select every combat unit (E)">Army</button>
    <button class="btn" data-act="home" title="Send the selection, or the army, back to the base (R)">Defend base</button>
    <button class="btn" data-act="stop" title="Stop the selection (G)">Stop</button>
    <span class="battle-sel" aria-live="polite"></span>
    <button class="btn battle-exit" data-act="exit" title="Back to the strategic map">Exit battle</button>`;
  document.body.append(hud);
  hud.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "army") army();
    else if (act === "home") defendBase();
    else if (act === "stop") stop();
    else if (act === "exit") app.setMode(null);
  });

  const showSel = () => {
    if (!B) return;
    const n = B.selected.length;
    hud.querySelector(".battle-sel").textContent = n ? `${n} selected` : "";
  };

  // --- commands ----------------------------------------------------------------------------------------------------
  const mine = () => B.sim.entities.filter((e) => e.owner === B.me);
  const alive = () => new Set(B.sim.entities.map((e) => e.id));
  function select(ids) {
    B.selected = ids.filter((id) => B.sim.entities.some((e) => e.id === id && e.owner === B.me));
    showSel();
    app.requestDraw();
  }
  function command(x, y) {
    if (!B.selected.length) return;
    // Smart command: on a visible enemy, go to it (attack arrives in M4); anywhere else, move there.
    const f = B.sim.fog[B.me];
    const hit = pickUnit(B.sim.entities.filter((e) => e.owner !== B.me && f.visible[B.sim.grid.cellAt(e.x, e.y)]), x, y, 0.5);
    const tx = hit ? hit.x : x, ty = hit ? hit.y : y;
    B.sim.issue({ type: "move", ids: B.selected, x: tx, y: ty });
    B.marker = { x: tx, y: ty, t0: performance.now(), enemy: !!hit };
  }
  function army() {
    select(mine().filter((e) => e.type !== "haul_crawler").map((e) => e.id));
  }
  function defendBase() {
    const ids = B.selected.length ? B.selected : mine().map((e) => e.id);
    B.sim.issue({ type: "move", ids, x: B.base[0], y: B.base[1] });
    B.marker = { x: B.base[0], y: B.base[1], t0: performance.now() };
  }
  function stop() {
    if (B.selected.length) B.sim.issue({ type: "stop", ids: B.selected });
  }

  // --- input -------------------------------------------------------------------------------------------------------
  const world = (e) => app.cam.toWorld(e.clientX, e.clientY);
  function onInput(type, e) {
    if (!B) return false;
    const canvas = e.target;
    if (type === "contextmenu") return true;
    if (type === "pointerdown") {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      app.cam.stop();
      B.ptr = { id: e.pointerId, button: e.button, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType === "touch" };
      return true;
    }
    if (type === "pointermove") {
      const p = B.ptr;
      if (!p || p.id !== e.pointerId) {
        // Hover: a move cursor over open ground while units are selected.
        canvas.style.cursor = B.selected.length ? "crosshair" : "default";
        return true;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      p.moved += Math.abs(dx) + Math.abs(dy);
      const pan = p.button === 1 || p.button === 2 || p.touch;
      if (pan && p.moved > 4) {
        app.cam.panBy(dx, dy);
        app.moved();
        app.requestDraw();
      } else if (p.button === 0 && p.moved > 5) {
        B.box = { x0: p.x0, y0: p.y0, x1: p.x, y1: p.y };
        app.requestDraw();
      }
      return true;
    }
    if (type === "pointerup" || type === "pointercancel") {
      const p = B.ptr;
      B.ptr = null;
      if (!p || type === "pointercancel") { B.box = null; return true; }
      const [x, y] = world(e);
      if (p.button === 0 && B.box) {
        const [ax, ay] = app.cam.toWorld(B.box.x0, B.box.y0);
        select(mergeSelection(B.selected, boxSelect(B.sim.entities, B.me, ax, ay, x, y), e.shiftKey));
        B.box = null;
      } else if (p.moved <= 4) {
        const own = pickUnit(mine(), x, y, 0.35 + 6 / app.cam.scale);
        if (p.button === 2 && !p.touch) command(x, y);
        else if (own) select(mergeSelection(B.selected, [own.id], e.shiftKey));
        else if (p.touch && B.selected.length) command(x, y);
        else if (!e.shiftKey) select([]);
      }
      app.requestDraw();
      return true;
    }
    return false;
  }

  function onKey(e) {
    if (!B || e.defaultPrevented || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (/^[1-9]$/.test(k)) {
      e.preventDefault();
      const n = +k;
      if (e.ctrlKey || e.metaKey) {
        B.groups.set(n, B.selected);
        app.ui.toast(`Group ${n}: ${B.selected.length} units`);
      } else {
        const ids = B.groups.get(n, alive());
        const now = performance.now();
        if (B.lastGroup?.n === n && now - B.lastGroup.t < 400 && ids.length) {
          const us = B.sim.entities.filter((u) => ids.includes(u.id));
          app.flyTo(us.reduce((a, u) => a + u.x, 0) / us.length, us.reduce((a, u) => a + u.y, 0) / us.length, app.cam.scale, 300);
        }
        B.lastGroup = { n, t: now };
        select(ids);
      }
    } else if (e.ctrlKey || e.metaKey) return;
    else if (k === "e") army();
    else if (k === "r") defendBase();
    else if (k === "g") stop();
  }

  // --- drawing -------------------------------------------------------------------------------------------------------
  const terrainLayer = {
    id: "battle-terrain",
    z: 88, // over the strategic map, under the 90s palette pass (89) and the state names
    visible: () => !!B,
    sig: () => (B ? B.scenario.id : ""),
    draw(ctx, vp, w, o) {
      B.terrain.draw(ctx, vp, o.s);
    },
  };
  const unitsOverlay = {
    id: "battle-units",
    z: 40,
    draw(ctx, cam) {
      if (!B) return;
      const px = 1 / cam.scale;
      const now = performance.now();
      const a = Math.min(1, B.acc / DT);
      const f = B.sim.fog[B.me];
      const ents = [...B.sim.entities].sort((p, q) => p.y - q.y);
      const sel = new Set(B.selected);
      // Command marker: a shrinking ring where the order went (red on an enemy).
      if (B.marker) {
        const age = (now - B.marker.t0) / 600;
        if (age < 1) {
          ctx.strokeStyle = B.marker.enemy ? "rgba(255,60,40,.95)" : "rgba(80,255,120,.95)";
          ctx.lineWidth = px * 2;
          ctx.beginPath();
          ctx.arc(B.marker.x, B.marker.y, px * (14 - age * 10), 0, Math.PI * 2);
          ctx.stroke();
        } else B.marker = null;
      }
      for (const e of ents) {
        if (e.owner !== B.me && !f.visible[B.sim.grid.cellAt(e.x, e.y)]) continue;
        const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
        drawUnit(ctx, e, x, y, B.factionOf[e.owner], px, now / 1000);
      }
      for (const e of ents) {
        if (!sel.has(e.id)) continue;
        const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
        drawSelection(ctx, e, x, y, px, 1);
      }
    },
  };
  const fogOverlay = {
    id: "battle-fog",
    z: 60,
    draw(ctx, cam) {
      if (!B) return;
      B.fog.draw(ctx, B.sim.fog[B.me], B.sim.fogVersion);
      // Beyond the battle map: black, as if the shroud ran on.
      const b = B.terrain.bounds, v = cam.view(), m = 1e3;
      ctx.fillStyle = "#000";
      ctx.fillRect(v.x0 - m, v.y0 - m, b.x0 - v.x0 + m, v.y1 - v.y0 + 2 * m);
      ctx.fillRect(b.x1, v.y0 - m, v.x1 - b.x1 + m, v.y1 - v.y0 + 2 * m);
      ctx.fillRect(b.x0, v.y0 - m, b.x1 - b.x0, b.y0 - v.y0 + m);
      ctx.fillRect(b.x0, b.y1, b.x1 - b.x0, v.y1 - b.y1 + m);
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
    const dt = Math.min(0.25, (now - (B.last || now)) / 1000);
    B.last = now;
    if (!document.hidden) {
      B.acc += dt;
      while (B.acc >= DT) {
        B.sim.step();
        B.acc -= DT;
      }
    }
    app.requestDraw();
    B.raf = requestAnimationFrame(loop);
  }

  // --- the mode ------------------------------------------------------------------------------------------------------
  let removers = [];
  async function enter(params) {
    const id = params?.scenario || DEFAULT_SCENARIO;
    const scenario = await getJSON(`data/scenarios/${id}.json`);
    const [map, unitTypes] = await Promise.all([getJSON(`data/tactical/${scenario.map}.json`), getJSON("data/units.json")]);
    if (app.mode !== "battle") return; // left while loading
    const sim = createSim({ map, unitTypes, scenario, seed: scenario.seed ?? 1 });
    const g = sim.grid;
    const me = (scenario.players.find((p) => p.human) || scenario.players[0]).id;
    const start = scenario.camera?.cell || [g.W / 2, g.H / 2];
    B = {
      scenario, sim, me, selected: [], groups: createGroups(), acc: 0, last: 0, box: null, ptr: null, marker: null,
      terrain: createTerrain(g), fog: createFog(g),
      factionOf: Object.fromEntries(scenario.players.map((p) => [p.id, p.faction])),
      base: [g.ox + start[0], g.oy + start[1]],
    };
    const b = B.terrain.bounds;
    const fit = Math.min(app.cam.w / (b.x1 - b.x0), (app.cam.h - 80) / (b.y1 - b.y0));
    app.cam.bounds = b;
    app.cam.limits = { min: fit, max: MAX_SCALE };
    app.setMapChrome({ labels: false, banners: false });
    document.body.classList.add("in-battle");
    app.panels.close();
    removers = [
      app.registerStaticLayer(terrainLayer),
      app.registerOverlay(fogOverlay),
      app.registerOverlay(unitsOverlay),
      app.registerOverlay(boxOverlay),
    ];
    app.setInputHook(onInput);
    hud.hidden = false;
    showSel();
    app.cam.stop();
    app.cam.x = B.base[0];
    app.cam.y = B.base[1];
    app.cam.scale = Math.min(MAX_SCALE, Math.max(fit, scenario.camera?.scale || 32));
    app.cam.clamp();
    app.moved();
    B.raf = requestAnimationFrame(loop);
    app.emit("battle", { started: true, scenario: id });
  }
  function exit() {
    if (B) cancelAnimationFrame(B.raf);
    B = null;
    for (const r of removers) r?.();
    removers = [];
    app.setInputHook(null);
    app.cam.bounds = null;
    app.cam.limits = null;
    app.setMapChrome({ labels: true, banners: true });
    document.body.classList.remove("in-battle");
    hud.hidden = true;
    app.home();
  }
  app.registerMode("battle", {
    enter: (p) => { enter(p).catch((err) => { console.error("battle failed to start", err); app.ui.toast("Battle failed to load"); app.setMode(null); }); },
    exit,
    onEscape: () => {
      if (B?.selected.length) { select([]); return true; } // Esc clears the selection first
      return true; // and otherwise stays in the battle (the main menu arrives in M5)
    },
  });
  app.hash.register("battle", {
    get: () => (app.mode === "battle" ? (app.modeParams?.scenario || DEFAULT_SCENARIO) : null),
    set: (v) => {
      if (v && app.mode !== "battle") app.setMode("battle", { scenario: v });
      else if (!v && app.mode === "battle") app.setMode(null);
    },
  });
  app.ui.addTopButton({
    id: "btn-battle", icon: "⚔", label: "Battle", title: "Open the M2 test battle in the Pilbara",
    onClick: () => app.setMode(app.mode === "battle" ? null : "battle", { scenario: DEFAULT_SCENARIO }),
  });
  window.addEventListener("keydown", onKey);

  // Debug and test handle.
  app.battle = {
    get sim() { return B?.sim || null; },
    get selected() { return B ? [...B.selected] : []; },
    select: (ids) => B && select(ids),
    command: (x, y) => B && command(x, y),
  };
}
