// Battle mode: a mission's 1 km battle map on the same canvas and camera, with the RTS on top.
//
//   #battle=<scenario id> opens it; the "Battle" top-bar button opens the base-building test (m3-test). The HUD's
//   Exit button returns to the strategic map.
//
// Controls (spec "Combat: C&C excitement, simple controls"):
//   left click a unit or building = select (Shift adds or removes) · left drag = box select (units)
//   right click = the smart command: move here; with haul crawlers over ore, harvest it; with a building selected,
//     set its rally point; on an enemy, go to it (combat arrives in M4)
//   right or middle drag, arrow keys / WASD, or the radar = scroll · wheel = zoom
//   Ctrl+1–9 = set a control group, 1–9 = select it (twice: centre) · E Army · R Defend base · G Stop
//   Sidebar: click an icon to build, click READY to place (left click on the map; right click or Esc cancels the
//     placement), right-click an icon to cancel and refund. Deploy: the mobile camp's button (or double-click it).
//   Touch: tap a unit to select, tap the ground to send the selection there, drag to scroll.
//
// The simulation (web/js/game/sim.js) runs at 20 ticks a second in a fixed-step loop; units are drawn every frame,
// interpolated between ticks. Terrain is a static layer (cached map), so it passes through the 90s palette; building
// sprites and icons are snapped to the palette when they are painted.
import { createSim, DT } from "../../game/sim.js";
import { createAI } from "../../game/ai.js";
import { createEffects } from "./effects.js";
import { boxSelect, pickUnit, mergeSelection, createGroups } from "../../game/select.js";
import { setHud } from "../../ui/topbar.js";
import { createTerrain } from "./terrain.js";
import { createFog } from "./fog.js";
import { drawUnit, drawSelection } from "./units.js";
import { drawBuilding, drawOre, drawGhost } from "./buildings.js";
import { createSidebar, SIDEBAR_W } from "./sidebar.js";
import { loadSprites, setQuantizer } from "./sprites.js";

const MAX_SCALE = 56; // css px per km at full zoom: a 1 km cell is big enough to see and click
const DEFAULT_SCENARIO = "m4-test";

async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

export function install(app) {
  let B = null; // the running battle, or null
  const quantize = (cv) => app.retro?.quantizeCanvas?.(cv) ?? cv;

  // --- HUD -----------------------------------------------------------------------------------------------------------
  const hud = document.createElement("div");
  hud.id = "battle-hud";
  hud.className = "panel battle-hud";
  hud.hidden = true;
  hud.innerHTML = `
    <button class="btn" data-act="army" title="Select every combat unit (E)">Army</button>
    <button class="btn" data-act="home" title="Send the selection, or the army, back to the base (R)">Defend base</button>
    <button class="btn" data-act="stop" title="Stop the selection (G)">Stop</button>
    <button class="btn" data-act="deploy" title="Unpack the mobile camp into a Site Office here" hidden>Deploy</button>
    <button class="btn" data-act="harvest" title="Send the selected haul crawlers back to harvesting" hidden>Harvest</button>
    <button class="btn" data-act="sell" title="Sell this building (50% back)" hidden>Sell</button>
    <span class="battle-sel" aria-live="polite"></span>
    <button class="btn battle-exit" data-act="exit" title="Back to the strategic map">Exit battle</button>`;
  document.body.append(hud);
  hud.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "army") army();
    else if (act === "home") defendBase();
    else if (act === "stop") stop();
    else if (act === "deploy") deploy();
    else if (act === "harvest") harvestSelected();
    else if (act === "sell") sellSelected();
    else if (act === "exit") app.setMode(null);
  });

  const selEntities = () => B.sim.entities.filter((e) => B.selected.includes(e.id));
  const showSel = () => {
    if (!B) return;
    const sel = selEntities();
    const n = sel.length;
    hud.querySelector(".battle-sel").textContent = n === 1 ? (B.sim.types[sel[0].type]?.name || B.sim.tech.buildings[sel[0].type]?.name || sel[0].type)
      : n ? `${n} selected` : "";
    hud.querySelector('[data-act="deploy"]').hidden = !sel.some((e) => e.type === "mobile_camp");
    hud.querySelector('[data-act="harvest"]').hidden = !sel.some((e) => e.job);
    hud.querySelector('[data-act="sell"]').hidden = !(sel.length === 1 && sel[0].kind === "building");
    const b = sel.length === 1 && sel[0].kind === "building" ? sel[0] : null;
    sidebar.info(b ? `<b>${B.sim.tech.buildings[b.type].name}</b>${b.powered ? "" : ' <span class="warn">· no power</span>'}<br>
      <span class="muted">${B.sim.tech.buildings[b.type].note || ""}${B.sim.tech.buildings[b.type].produces ? " Right-click the map to set its rally point." : ""}</span>` : "");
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
    const sel = selEntities();
    if (!sel.length) return;
    const g = B.sim.grid;
    // A selected building: right-click sets its rally point.
    if (sel.length === 1 && sel[0].kind === "building") {
      B.sim.issue({ type: "rally", id: sel[0].id, x, y });
      B.marker = { x, y, t0: performance.now() };
      return;
    }
    const units = sel.filter((e) => e.kind !== "building");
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
      return;
    }
    B.sim.issue({ type: "move", ids: units.map((e) => e.id), x, y });
    B.marker = { x, y, t0: performance.now() };
  }
  function army() {
    select(mine().filter((e) => e.kind !== "building" && !e.job && e.type !== "mobile_camp").map((e) => e.id));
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
    callout.textContent = text;
    callout.className = `battle-callout ${tone}`;
    callout.hidden = false;
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => (callout.hidden = true), 2400);
  }
  function callouts(events, now) {
    for (const ev of events) {
      const mineEv = ev.owner === B.me;
      if (ev.type === "attacked" && mineEv) say("Base under attack", now, "alarm", 12000);
      else if (ev.type === "ready" && mineEv) say("Construction complete", now, "", 500);
      else if (ev.type === "unit" && mineEv) say("Unit ready", now, "", 1500);
      else if (ev.type === "death" && mineEv) say(ev.kind === "building" ? "Building lost" : "Unit lost", now, "warn", ev.kind === "building" ? 3000 : 6000);
      else if (ev.type === "captured" && ev.from === B.me) say("Building captured by a lobbyist", now, "alarm", 3000);
      else if (ev.type === "captured" && mineEv) say("Building captured", now, "", 3000);
      else if (ev.type === "sold" && mineEv) say(ev.kickback ? "Kickback received" : "Building sold", now, "", 1000);
      else if (ev.type === "surge" && mineEv) say("SURGE! Feel the vibe", now, "", 1000);
    }
  }
  const resultEl = document.createElement("div");
  resultEl.className = "battle-result panel";
  resultEl.hidden = true;
  document.body.append(resultEl);
  function showResult(r) {
    const won = r.winners.includes(B.me);
    const P = B.sim.players[B.me];
    resultEl.innerHTML = `<h2>${won ? "Mission accomplished" : "Mission failed"}</h2>
      <p>${won ? "The Iron Compact's base is rubble." : "Your base has fallen."}</p>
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

  // --- sidebar -------------------------------------------------------------------------------------------------------
  const sidebar = createSidebar(app, {
    onBuild: (item) => B && B.sim.issue({ type: "build", owner: B.me, item }),
    onCancel: (category) => { if (!B) return; B.sim.issue({ type: "cancel", owner: B.me, category }); if (B.placing && category === B.sim.tech.buildings[B.placing]?.category) B.placing = null; },
    onPlace: (item) => { if (B) { B.placing = item; app.ui.toast(`Place the ${B.sim.tech.buildings[item].name}: left click · right click cancels`); } },
    onExport: () => B && B.sim.issue({ type: "export", owner: B.me, on: !B.sim.players[B.me].exportRaw }),
    onSurge: () => B && B.sim.issue({ type: "surge", owner: B.me }),
    onRadar: (fx, fy) => {
      if (!B) return;
      const [x, y] = sidebar.radarToWorld(B, fx, fy);
      app.cam.stop();
      app.cam.x = x + SIDEBAR_W / 2 / app.cam.scale;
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
      B.mouse = world(e);
      const p = B.ptr;
      if (!p || p.id !== e.pointerId) {
        canvas.style.cursor = B.placing ? "copy" : B.selected.length ? "crosshair" : "default";
        if (B.placing) app.requestDraw();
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
      } else if (p.button === 0 && p.moved > 5 && !B.placing) {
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
      if (p.button === 0 && B.box) {
        const [ax, ay] = app.cam.toWorld(B.box.x0, B.box.y0);
        select(mergeSelection(B.selected, boxSelect(B.sim.entities, B.me, ax, ay, x, y), e.shiftKey));
        B.box = null;
      } else if (p.moved <= 4) {
        const own = pickUnit(mine().filter((u) => u.kind !== "building"), x, y, 0.35 + 6 / app.cam.scale)
          || mine().find((b) => b.kind === "building" && x >= B.sim.grid.ox + b.cx && x < B.sim.grid.ox + b.cx + b.w && y >= B.sim.grid.oy + b.cy && y < B.sim.grid.oy + b.cy + b.h);
        const now = performance.now();
        if (p.button === 2 && !p.touch) command(x, y);
        else if (own) {
          if (own.type === "mobile_camp" && B.lastClick?.id === own.id && now - B.lastClick.t < 350) { select([own.id]); deploy(); }
          else select(mergeSelection(B.selected, [own.id], e.shiftKey));
          B.lastClick = { id: own.id, t: now };
        } else if (p.touch && B.selected.length) command(x, y);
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
        app.ui.toast(`Group ${n}: ${B.selected.length} selected`);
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
  const worldOverlay = {
    id: "battle-world",
    z: 40,
    draw(ctx, cam) {
      if (!B) return;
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
        if (e.kind === "building") drawBuilding(ctx, e, g, B.factionOf[e.owner], cam.scale, { quantize: q });
        else {
          const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a;
          drawUnit(ctx, e, x, y, B.factionOf[e.owner], px, now / 1000);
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
      B.effects.drawOver(ctx, B.sim, now, px, (x, y) => f.visible[g.cellAt(x, y)] === 1);
      if (B.placing && B.mouse) {
        const def = B.sim.tech.buildings[B.placing];
        const [cx, cy] = placeCell(B.placing, B.mouse[0], B.mouse[1]);
        drawGhost(ctx, g, B.placing, def.size, cx, cy, B.sim.canPlace(B.me, B.placing, cx, cy).ok, B.factionOf[B.me], cam.scale, quantize);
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
      while (B.acc >= DT && !B.over) {
        B.sim.step();
        B.acc -= DT;
        B.effects.consume(B.sim, B.me, app.cam.view(), now);
        callouts(B.sim.events, now);
        if (B.sim.result && !B.over) { B.over = true; showResult(B.sim.result); }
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
      setHud("credits", Math.floor(P.credits).toLocaleString("en-AU"));
      setHud("power", `${P.power.supply}/${P.power.demand} MW`);
      setHud("compute", `${Math.floor(P.compute)} PF`);
      if (P.power.ratio < 1 && !B.lowPower) say("Insufficient power", now, "warn");
      B.lowPower = P.power.ratio < 1;
      // Selected units that died or deployed drop out of the selection.
      const live = alive();
      if (B.selected.some((id) => !live.has(id))) select(B.selected.filter((id) => live.has(id)));
    }
    app.requestDraw();
    B.raf = requestAnimationFrame(loop);
  }

  // --- the mode ------------------------------------------------------------------------------------------------------
  let removers = [];
  async function enter(params) {
    const id = params?.scenario || DEFAULT_SCENARIO;
    const scenario = await getJSON(`data/scenarios/${id}.json`);
    const [map, unitTypes, techtree] = await Promise.all([
      getJSON(`data/tactical/${scenario.map}.json`), getJSON("data/units.json"), getJSON("data/techtree.json"),
      loadSprites(),
    ]);
    if (app.mode !== "battle") return; // left while loading
    const sim = createSim({ map, unitTypes, scenario, seed: scenario.seed ?? 1, techtree });
    for (const p of scenario.players) if (!p.human && p.ai) sim.addController(createAI(sim, p.id, p.ai).tick);
    const g = sim.grid;
    const me = (scenario.players.find((p) => p.human) || scenario.players[0]).id;
    const start = scenario.camera?.cell || [g.W / 2, g.H / 2];
    B = {
      scenario, sim, me, selected: [], groups: createGroups(), acc: 0, last: 0, box: null, ptr: null, marker: null,
      placing: null, mouse: null, terrain: createTerrain(g), fog: createFog(g), effects: createEffects(), said: {}, over: false,
      factionOf: Object.fromEntries(scenario.players.map((p) => [p.id, p.faction])),
      base: [g.ox + start[0], g.oy + start[1]],
    };
    const b = B.terrain.bounds;
    const fit = Math.min((app.cam.w - SIDEBAR_W) / (b.x1 - b.x0), (app.cam.h - 80) / (b.y1 - b.y0));
    app.cam.bounds = b;
    app.cam.limits = { min: fit, max: MAX_SCALE };
    app.cam.insets = { right: SIDEBAR_W };
    app.setMapChrome({ labels: false, banners: false });
    document.body.classList.add("in-battle");
    app.panels.close();
    removers = [
      app.registerStaticLayer(terrainLayer),
      app.registerOverlay(fogOverlay),
      app.registerOverlay(worldOverlay),
      app.registerOverlay(boxOverlay),
    ];
    app.setInputHook(onInput);
    hud.hidden = false;
    sidebar.show(B);
    showSel();
    app.cam.stop();
    app.cam.scale = Math.min(MAX_SCALE, Math.max(fit, scenario.camera?.scale || 32));
    app.cam.x = B.base[0] + SIDEBAR_W / 2 / app.cam.scale;
    app.cam.y = B.base[1];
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
    app.cam.insets = null;
    app.setMapChrome({ labels: true, banners: true });
    document.body.classList.remove("in-battle");
    hud.hidden = true;
    sidebar.hide();
    callout.hidden = true;
    resultEl.hidden = true;
    mapCanvas.style.transform = "";
    for (const k of ["credits", "power", "compute"]) setHud(k, null);
    app.home();
  }
  app.registerMode("battle", {
    enter: (p) => { enter(p).catch((err) => { console.error("battle failed to start", err); app.ui.toast("Battle failed to load"); app.setMode(null); }); },
    exit,
    onEscape: () => {
      if (B?.placing) { B.placing = null; app.requestDraw(); return true; }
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
    id: "btn-battle", icon: "⚔", label: "Battle", title: "Open the M4 test battle: hold the Pilbara against the Iron Compact",
    onClick: () => app.setMode(app.mode === "battle" ? null : "battle", { scenario: DEFAULT_SCENARIO }),
  });
  window.addEventListener("keydown", onKey);

  // Debug and test handle.
  app.battle = {
    get sim() { return B?.sim || null; },
    get selected() { return B ? [...B.selected] : []; },
    get placing() { return B?.placing || null; },
    select: (ids) => B && select(ids),
    command: (x, y) => B && command(x, y),
  };
}
