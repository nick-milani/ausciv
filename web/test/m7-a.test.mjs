// M7, the Collective's Missions 4, 5 and 7: Green Steel (Spencer Gulf, a base under siege), The Long Haul (the
// Nullarbor, a convoy escort with no base) and The Pits (Latrobe Valley, a strike squad, then the mobile camp).
// Each is played to a win by a script, twice, and the two runs must end on the same sim hash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json");
const techtree = load("techtree.json");
const DEBUG = !!process.env.M7_DEBUG;

function boot(id) {
  const sc = structuredClone(load(`scenarios/${id}.json`));
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && !p.human) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = createMission(sim, sc.mission, { me: 0 });
  sim.addController(mission.tick);
  return { sim, mission, sc };
}
const status = (a) => `${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; t ${Math.round(a.sim.tick / TICK_HZ)} s; ${a.mission.result?.reason || "running"}`;
function runUntil(a, secs) {
  for (let t = 0; t < secs * TICK_HZ && !a.mission.result; t++) {
    a.sim.step();
    if (DEBUG && a.sim.tick % ((a.sc.id === "c-long-haul" ? 10 : 30) * TICK_HZ) === 0) {
      const P = a.sim.players[0], n = (o) => a.sim.entities.filter((e) => e.owner === o && e.kind !== "building").length;
      console.log(`  ${status(a)} | credits ${Math.round(P.credits)} power ${P.power.supply}/${P.power.demand} | units ${n(0)} vs ${n(1)} | blds ${a.sim.entities.filter((e) => e.owner === 0 && e.kind === "building").length} vs ${a.sim.entities.filter((e) => e.owner === 1 && e.kind === "building").length} | jobs ${a.sim.entities.filter((e) => e.owner === 0 && e.job).map((e) => e.job.state + "@" + Math.round(e.x - a.sim.grid.ox) + "," + Math.round(e.y - a.sim.grid.oy)).join(" ")} stock ${Math.round(P.stock)} | convoy ${a.sim.entities.filter((e) => e.group === "convoy").map((e) => Math.round(e.x - a.sim.grid.ox) + ":" + Math.round(e.hp)).join(" ")}`);
    }
  }
}
const fighters = (s, f = () => true) => s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.weapon && !e.job && f(e)).map((e) => e.id);
/** Every `every` seconds after `from`, send the player's fighters at the first target still standing. */
function assault(sim, targets, from, every = 30, min = 6) {
  sim.addController((s) => {
    if (s.tick < from * TICK_HZ || s.tick % (every * TICK_HZ)) return;
    const t = targets.map((f) => s.entities.find(f)).find(Boolean);
    const ids = fighters(s);
    if (t && ids.length >= min) s.issue({ type: "attack", ids, target: t.id });
  });
}

test("Missions 4, 5 and 7 load cleanly: every building spawned, on land, no overlapping footprints", () => {
  for (const id of ["c-green-steel", "c-long-haul", "c-the-pits"]) {
    const { sim, sc } = boot(id);
    const blds = sim.entities.filter((e) => e.kind === "building");
    assert.equal(blds.length, sc.buildings.length, `${id}: every building spawned`);
    const cells = blds.flatMap((b) => b.cells);
    assert.equal(new Set(cells).size, cells.length, `${id}: no overlapping footprints`);
    const map = load(`tactical/${sc.map}.json`), cost = Object.fromEntries(map.tables.ground.map((g) => [g.id, g.cost]));
    for (const bl of blds) assert.ok(bl.cells.every((k) => cost[map.ground[k]] > 0), `${id}: ${bl.type} on land`);
    assert.ok(sim.entities.filter((e) => e.kind !== "building" && !e.job).length >= sc.units.filter((u) => u.type !== "haul_crawler").reduce((n, u) => n + (u.count || 1), 0), `${id}: every unit spawned`);
  }
});

// --- Mission 4: Green Steel -------------------------------------------------------------------------------------------

function playGreenSteel() {
  const a = boot("c-green-steel");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["power", "power", "power", "power", "defence", "power", "power", "defence"], waves: [],
    army: { infantry: ["heavy_infantry"], vehicles: ["war_rig", "ute"] } }).tick);
  a.sim.addController((s) => { // a Solar Farm lost is a Solar Farm rebuilt (the AI places what the queue finishes)
    if (s.tick % (5 * TICK_HZ)) return;
    const farms = s.entities.filter((e) => e.owner === 0 && e.type === "solar_farm").length;
    if (farms < 10 && !s.players[0].queues.buildings) s.issue({ type: "build", owner: 0, item: "solar_farm", n: 1 });
  });
  a.sim.addController((s) => { // from ten minutes, every fighter goes on assault (the Attack command: threats first)
    if (s.tick < 600 * TICK_HZ || s.tick % (30 * TICK_HZ)) return;
    const ids = fighters(s, (e) => !e.assault);
    if (ids.length >= 6) s.issue({ type: "assault", ids });
  });
  runUntil(a, 25 * 60);
  return a;
}
test("Green Steel (Spencer Gulf): a scripted win (ten solar farms held five minutes, the sabotage camp burnt), the same every time", () => {
  const a = playGreenSteel();
  assert.equal(a.sim.grid.theatre, "desert");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  if (DEBUG) console.log("Green Steel won at", Math.round(a.sim.tick / TICK_HZ), "s");
  const b = playGreenSteel();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 5: The Long Haul -----------------------------------------------------------------------------------------

/** The convoy in legs along the highway: the escorts clear each leg, then the crawlers follow. */
function playLongHaul() {
  const a = boot("c-long-haul");
  const legs = [[22, 50], [40, 50], [56, 49], [66, 48], [80, 50], [96, 50], [110, 50], [121, 50]];
  let leg = 0, sentEsc = -1, sentConvoy = -1, legAt = 0;
  a.sim.addController((s) => {
    if (s.tick % (2 * TICK_HZ)) return;
    const G = s.grid, F = s.fog[0].visible;
    const mine = s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.hp > 0);
    const convoy = mine.filter((e) => e.group === "convoy"), esc = mine.filter((e) => e.group !== "convoy" && e.weapon);
    const [lx, ly] = legs[leg], X = G.ox + lx + 0.5, Y = G.oy + ly + 0.5;
    const mid = (l) => l.length ? [l.reduce((q, e) => q + e.x, 0) / l.length, l.reduce((q, e) => q + e.y, 0) / l.length] : [X, Y];
    const [ex, ey] = mid(esc), [cx, cy] = mid(convoy);
    const foes = s.entities.filter((e) => e.owner === 1 && e.hp > 0 && F[G.cellAt(e.x, e.y)] && Math.hypot(e.x - ex, e.y - ey) < 10);
    if (sentEsc !== leg || (s.tick - legAt) % (20 * TICK_HZ) === 0) { // (re)send the escort to the end of the leg
      sentEsc = leg;
      if (esc.length) s.issue({ type: "attackmove", ids: esc.map((e) => e.id), x: X, y: Y });
    }
    const cleared = !foes.length && Math.hypot(ex - X, ey - Y) < 5;
    if (cleared && sentConvoy !== leg) { sentConvoy = leg; s.issue({ type: "move", ids: convoy.map((e) => e.id), x: X, y: Y }); }
    if (sentConvoy === leg && Math.hypot(cx - X, cy - Y) < 4 && leg < legs.length - 1) { leg++; legAt = s.tick; }
    if (foes.length && sentConvoy === leg) { // trouble ahead: the crawlers stop and wait for the escort
      const moving = convoy.filter((e) => e.moving).map((e) => e.id);
      if (moving.length && Math.hypot(cx - X, cy - Y) > 4) { s.issue({ type: "stop", ids: moving }); sentConvoy = -1; }
    }
  });
  runUntil(a, 20 * 60);
  return a;
}
test("The Long Haul (the Nullarbor): a scripted convoy run (the roadhouse crew joins, three crawlers arrive), the same every time", () => {
  const a = playLongHaul();
  assert.equal(a.sim.grid.theatre, "nullarbor");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  assert.ok(a.sim.entities.filter((e) => e.group === "roadhouse").every((e) => e.owner === 0), "the roadhouse crew joined");
  assert.ok(a.mission.objectives.find((o) => o.id === "roadhouse").done, "the roadhouse objective is done");
  const arrived = a.sim.entities.filter((e) => e.group === "convoy" && e.owner === 0 && Math.hypot(e.x - (a.sim.grid.ox + 121), e.y - (a.sim.grid.oy + 50)) <= 6);
  assert.ok(arrived.length >= 3, `three crawlers arrived (${arrived.length})`);
  if (DEBUG) console.log("Long Haul won at", Math.round(a.sim.tick / TICK_HZ), "s with", a.sim.entities.filter((e) => e.group === "convoy").length, "crawlers");
  const b = playLongHaul();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("The Long Haul: lose the convoy and the mission is lost", () => {
  const a = boot("c-long-haul");
  for (const e of a.sim.entities.filter((q) => q.group === "convoy").slice(0, 3)) a.sim.damage(e, e.hp + 1, { owner: 1, kind: "shell" });
  runUntil(a, 5);
  assert.equal(a.mission.result?.won, false);
});

// --- Mission 7: The Pits ----------------------------------------------------------------------------------------------

function playPits() {
  const a = boot("c-the-pits");
  const G = a.sim.grid;
  const ai = createAI(a.sim, 0, { buildOrder: ["power", "refinery", "barracks", "defence", "defence", "power", "factory", "defence", "lab", "power", "compute", "defence", "power", "compute", "defence", "power", "compute", "defence", "defence"], waves: [], army: { infantry: [], vehicles: [] } }); // no army of its own: utes below
  const hq = (s) => s.entities.some((e) => e.owner === 0 && e.type === "site_office");
  a.sim.addController((s) => { if (hq(s)) ai.tick(); }); // the AI runs the base once the camp is down
  a.sim.addController((s) => { // utes for the drones (raids come from every side), with money to spare
    if (s.tick % (15 * TICK_HZ) || !s.entities.some((e) => e.owner === 0 && e.type === "machine_shop")) return;
    if (s.players[0].credits > 900 && s.entities.filter((e) => e.owner === 0 && e.type === "ute").length < 8) s.issue({ type: "build", owner: 0, item: "ute", n: 1 });
  });
  // The strike squad takes the post on assault (threats first, then the tower, the power, the office).
  a.sim.addController((s) => {
    if (s.tick % (10 * TICK_HZ) !== TICK_HZ || hq(s)) return;
    const ids = fighters(s, (e) => e.type !== "security_crew");
    if (ids.length) s.issue({ type: "assault", ids });
  });
  // The camp drives up towards the pit and deploys where it stops (a step aside if something is in the way).
  let campSent = 0, tries = 0;
  a.sim.addController((s) => {
    if (s.tick % TICK_HZ) return;
    const camp = s.entities.find((e) => e.owner === 0 && e.type === "mobile_camp");
    if (!camp) return;
    if (!campSent) { campSent = s.tick; s.issue({ type: "move", ids: [camp.id], x: G.ox + 46.5, y: G.oy + 40.5 }); return; }
    if (camp.moving) return;
    if (tries++ % 3 === 2) s.issue({ type: "move", ids: [camp.id], x: camp.x + 2, y: camp.y + 1 });
    else s.issue({ type: "deploy", id: camp.id });
  });
  if (process.env.PITS_LOG) a.sim.addController((s) => { if (s.tick % (60 * TICK_HZ)) return; const m = s.entities.filter((e) => e.owner === 0), en = s.entities.filter((e) => e.owner === 1 && e.kind !== "building");
    const c = (t) => m.filter((e) => e.type === t).length; const P = s.players[0];
    console.log(`${s.tick / 1200}m cr ${Math.floor(P.credits)} pow ${P.power.supply}/${P.power.demand} bld ${m.filter((e) => e.kind === "building").length} tur ${c("turret")} ute ${c("ute")} dc ${c("data_centre")} craw ${c("haul_crawler")} army ${m.filter((e) => e.kind !== "building" && e.weapon).length} | enemy units ${en.length}: ${[...new Set(en.map((e) => e.type))].map((t) => t + "×" + en.filter((e) => e.type === t).length).join(" ")}`); });
  a.sim.addController((s) => { // a lost Data Centre or turret is rebuilt (the build order only builds each once)
    if (s.tick % (5 * TICK_HZ) || !hq(s)) return;
    const n = (t) => s.entities.filter((e) => e.owner === 0 && e.type === t).length, P = s.players[0];
    const busy = P.queues.buildings || P.backlog.buildings.length || P.queues.defences || P.backlog.defences.length;
    if (busy || s.tick < 9 * 60 * TICK_HZ) return;
    if (n("turret") < 6 && P.credits >= 600) s.issue({ type: "build", owner: 0, item: "turret" });
    else if (n("data_centre") < 3 && P.credits >= 2500) s.issue({ type: "build", owner: 0, item: "data_centre" });
  });
  runUntil(a, 35 * 60);
  return a;
}
test("The Pits (Latrobe Valley): a scripted win (the drone post cleared, the camp deployed, the first model trained), the same every time", () => {
  const a = playPits();
  assert.equal(a.sim.grid.theatre, "coast");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  if (DEBUG) console.log("The Pits won at", Math.round(a.sim.tick / TICK_HZ), "s");
  const b = playPits();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});
