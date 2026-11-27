// The Deep Seam's Missions 8-10 (M7): Theme Park (the Gold Coast: buy the parks with lobbyists, evict the head
// office), The Overburden (the Snowy: a vanguard takes the landing site, the convoy brings the money, then the robot
// works and the dam) and Vacant Possession (the lair: hold the Core until it goes live; the Deep Seam's finale).
// Each is played by a script to a win that replays to the same hash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json");
const techtree = load("techtree.json");

function boot(id, edit) {
  const sc = structuredClone(load(`scenarios/${id}.json`));
  if (edit) edit(sc);
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && !p.human) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = createMission(sim, sc.mission, { me: 0 });
  sim.addController(mission.tick);
  if (process.env.M7D_DEBUG) sim.addController((s) => { if (s.tick % (60 * TICK_HZ)) return; // a progress line a minute
    const n = (o) => s.entities.filter((e) => e.owner === o && e.kind !== "building").length, b = (o) => s.entities.filter((e) => e.owner === o && e.kind === "building").length;
    console.log(id, s.tick / TICK_HZ, mission.objectives.map((o) => `${o.id}:${o.done}`).join(" "), "units", [0, 1, 2, 3].map(n).join("/"), "blds", [0, 1, 2, 3].map(b).join("/"),
      "cr", Math.round(s.players[0].credits), "pow", s.players[0].power.supply, "/", s.players[0].power.demand, "dc", s.entities.filter((e) => e.type === "data_centre").map((e) => e.owner).join(""), "lob", s.entities.filter((e) => e.owner === 0 && e.type === "lobbyist").map((e) => `${e.order?.type || "-"}@${Math.round(e.x - s.grid.ox)},${Math.round(e.y - s.grid.oy)}`).join(" ")); });
  return { sim, mission, sc };
}
const runUntil = (sim, mission, secs) => { for (let t = 0; t < secs * TICK_HZ && !mission.result; t++) { sim.step(); if (process.env.M7D_DEBUG > 1) trace(sim); } };
function trace(s) {
  for (const e of s.events) if ((e.type === "death" && e.kind === "building") || ["captured", "objective", "reinforcements", "joined", "core-online", "static"].includes(e.type))
    console.log(" ", s.tick / TICK_HZ, e.type, e.item || e.id || "", e.owner ?? "", "by", e.by ?? "", Math.round((e.x ?? s.grid.ox) - s.grid.ox), Math.round((e.y ?? s.grid.oy) - s.grid.oy));
}
const status = (a) => `objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; t ${Math.round(a.sim.tick / TICK_HZ)} s; ${a.mission.result?.reason || "no result"}`;
const fighters = (s) => s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.weapon && !e.job);
const foe = (s, e) => !s.ofTeam(e.owner, 0) && e.hp > 0;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Every `every` seconds from `from`, once `ready()` holds, send the fighters at the first target still standing. */
/** With `rally` ([cx, cy]) the army gathers there first and goes in together. */
function assault(sim, targets, from, { every = 20, min = 6, ready = () => true, rally = null } = {}) {
  let gathered = !rally;
  sim.addController((s) => {
    if (s.tick < from * TICK_HZ || s.tick % (every * TICK_HZ) || !ready()) return;
    const t = targets.map((f) => s.entities.find((e) => foe(s, e) && f(e))).find(Boolean);
    const army = fighters(s), ids = army.map((e) => e.id);
    if (!t || ids.length < min) return;
    if (!gathered) {
      const at = { x: s.grid.ox + rally[0], y: s.grid.oy + rally[1] };
      const near = army.filter((e) => dist(e, at) < 6).length;
      if (near < army.length * 0.75) { s.issue({ type: "attackmove", ids, x: at.x, y: at.y }); return; }
      gathered = true;
    }
    // Attack-move: the defenders first (an attack order on a building ignores whoever shoots back), then the target.
    const guarded = s.entities.some((e) => foe(s, e) && e.weapon && e.kind !== "building" && dist(e, t) < 8);
    s.issue(guarded ? { type: "attackmove", ids, x: t.x, y: t.y } : { type: "attack", ids, target: t.id });
  });
}

test("the three missions load: every building on land, no overlaps, played by the Deep Seam", () => {
  for (const id of ["ds-theme-park", "ds-overburden", "ds-vacant-possession"]) {
    const { sim, sc } = boot(id);
    const blds = sim.entities.filter((e) => e.kind === "building");
    assert.equal(blds.length, sc.buildings.length, `${id}: every building spawned`);
    const cells = blds.flatMap((b) => b.cells);
    assert.equal(new Set(cells).size, cells.length, `${id}: no overlapping footprints`);
    const map = load(`tactical/${sc.map}.json`), cost = Object.fromEntries(map.tables.ground.map((g) => [g.id, g.cost]));
    for (const bl of blds) assert.ok(bl.cells.every((k) => cost[map.ground[k]] > 0), `${id}: ${bl.type} on land`);
    assert.equal(sc.players[0].faction, "deepseam");
    assert.equal(sc.mission.winTitle && sc.briefing.portrait, "foreman");
  }
});

// --- Mission 8: Theme Park ----------------------------------------------------------------------------------------------

/** Buy the parks one by one: the fighters clear a park's turnstiles (its turrets and guards, 9 km up the road from
 *  the Data Centre, out of its sight), wait there, and the lobbyists walk on in. */
function parkBuyer(sim) {
  sim.addController((s) => {
    if (s.tick % 10) return;
    const hq = s.entities.find((e) => e.owner === 0 && e.type === "compact_hq");
    if (!hq || s.entities.filter((e) => e.owner === 0 && e.type === "data_centre").length >= 3) return;
    const dc = s.entities.filter((e) => e.type === "data_centre" && foe(s, e)).sort((a, b) => dist(a, hq) - dist(b, hq) || a.id - b.id)[0];
    if (!dc) return;
    const gate = { x: dc.x, y: dc.y - 9 };
    const army = fighters(s), lobby = s.entities.filter((e) => e.owner === 0 && e.type === "lobbyist");
    const guards = s.entities.filter((e) => foe(s, e) && e.weapon && (dist(e, gate) < 7 || (e.kind !== "building" && dist(e, dc) < 5))).sort((a, b) => dist(a, gate) - dist(b, gate) || a.id - b.id);
    if (guards.length) {
      if (army.length >= 8) s.issue({ type: "attack", ids: army.map((e) => e.id), target: guards[0].id });
      if (s.tick % 100 === 0 && lobby.length) s.issue({ type: "move", ids: lobby.map((e) => e.id), x: gate.x, y: gate.y - 6 });
      return;
    }
    if (s.tick % 100) return;
    const away = army.filter((e) => dist(e, gate) > 3);
    if (away.length) s.issue({ type: "move", ids: away.map((e) => e.id), x: gate.x, y: gate.y });
    const free = lobby.filter((e) => e.order?.type !== "capture");
    if (free.length) s.issue({ type: "capture", ids: free.slice(0, 2).map((e) => e.id), target: dc.id });
  });
}
function playThemePark() {
  const a = boot("ds-theme-park");
  const bought = () => a.mission.objectives.find((o) => o.id === "parks").done;
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["power", "power", "power"],
    army: { infantry: ["private_security"], vehicles: ["drill_tank"], beasts: ["emu", "drop_bear"] }, waves: [] }).tick);
  a.sim.addController((s) => { // keep three lobbyists in hand
    if (s.tick % (15 * TICK_HZ) === 0 && !bought() && s.entities.filter((e) => e.owner === 0 && e.type === "lobbyist").length < 3) s.issue({ type: "build", owner: 0, item: "lobbyist", n: 1 });
  });
  parkBuyer(a.sim);
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ) === 0 && s.players[0].credits > 900) s.issue({ type: "build", owner: 0, item: "drill_tank", n: 1 }); });
  assault(a.sim, [(e) => e.type === "turret" && e.owner === 1, (e) => e.type === "site_office"], 0, { ready: bought, min: 20, rally: [60, 58] });
  runUntil(a.sim, a.mission, 35 * 60);
  return a;
}
test("Theme Park (the Gold Coast): a scripted win (three parks bought with lobbyists, the head office evicted), the same every time", () => {
  const a = playThemePark();
  assert.equal(a.sim.grid.theatre, "coast");
  assert.equal(a.mission.result?.won, true, status(a));
  assert.ok(a.sim.entities.filter((e) => e.owner === 0 && e.type === "data_centre").length >= 3, "three parks bought");
  const b = playThemePark();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 9: The Overburden ------------------------------------------------------------------------------------------

function playOverburden() {
  const a = boot("ds-overburden");
  const S = a.sim;
  // The vanguard: past the snowed-in surveyors, then at the ridge turrets.
  S.addController((s) => {
    if (s.tick % (5 * TICK_HZ) || a.mission.objectives.find((o) => o.id === "landing").done) return;
    const van = fighters(s);
    const t = s.entities.find((e) => e.owner === 2 && e.type === "turret");
    if (s.tick < 40 * TICK_HZ) s.issue({ type: "move", ids: van.map((e) => e.id), x: s.grid.ox + 93, y: s.grid.oy + 33 });
    else if (t) s.issue({ type: "attack", ids: van.map((e) => e.id), target: t.id });
  });
  // Once the money flows: the base builds up and trains an army.
  let ai = null;
  S.addController((s) => {
    if (!ai && a.mission.objectives.find((o) => o.id === "landing").done) {
      ai = createAI(s, 0, { buildOrder: ["power", "kennel", "defence", "power"], army: { infantry: ["private_security"], vehicles: ["drill_tank", "branded_drone"] }, waves: [] });
      s.addController(ai.tick);
    }
  });
  const landed = () => a.mission.objectives.find((o) => o.id === "landing").done;
  assault(S, [(e) => e.owner === 1 && e.type === "site_office", (e) => e.owner === 1 && e.type === "machine_shop", (e) => e.owner === 1 && e.type === "data_centre"],
    0, { ready: landed, min: 10, every: 30 });
  runUntil(S, a.mission, 35 * 60);
  return a;
}
test("The Overburden (the Snowy): the vanguard takes the landing site, the convoy arrives, a scripted win, the same every time", () => {
  const a = playOverburden();
  assert.equal(a.sim.grid.theatre, "alpine");
  assert.equal(a.mission.result?.won, true, status(a));
  assert.ok(a.sim.entities.some((e) => e.group === "convoy"), "the convoy arrived");
  assert.ok(a.sim.players[0].earned > 2000, "the trucks shipped ore");
  const b = playOverburden();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("The Overburden: a skeleton base (no money, one truck); the survey crew joins; the convoy comes after the landing", () => {
  const a = boot("ds-overburden");
  assert.equal(a.sim.players[0].credits, 0);
  assert.equal(a.sim.entities.filter((e) => e.owner === 0 && e.type === "armoured_truck").length, 1, "one truck at first");
  const van = fighters(a.sim).map((e) => e.id);
  a.sim.issue({ type: "move", ids: van, x: a.sim.grid.ox + 93, y: a.sim.grid.oy + 33 });
  runUntil(a.sim, a.mission, 60);
  assert.ok(a.mission.check({ group: { name: "surveyors", count: 5 } }), "the survey crew joined");
  assert.ok(!a.sim.entities.some((e) => e.group === "convoy"), "no convoy before the landing");
  for (const t of a.sim.entities.filter((e) => e.owner === 2 && e.type === "turret")) a.sim.damage(t, t.hp + 1, { owner: 0 });
  runUntil(a.sim, a.mission, 2);
  assert.equal(a.sim.entities.filter((e) => e.group === "convoy" && e.type === "armoured_truck").length, 2, "the convoy brought the trucks");
});

// --- Mission 10: Vacant Possession (the finale) -------------------------------------------------------------------------

function playLair() {
  const a = boot("ds-vacant-possession");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["defence", "defence", "power", "defence", "defence", "power", "defence"],
    army: { infantry: ["private_security"], vehicles: ["drill_tank", "drill_tank", "branded_drone"] }, waves: [] }).tick);
  runUntil(a.sim, a.mission, 20 * 60);
  return a;
}
test("Vacant Possession (the lair): the Core holds through the last assault, goes live and repossesses everything: a won finale, the same every time", () => {
  const a = playLair();
  assert.equal(a.sim.grid.theatre, "desert");
  assert.equal(a.mission.result?.won, true, status(a));
  assert.equal(a.mission.result?.ending, true, "the rogue ending played");
  assert.ok(a.sim.tick > a.sc.mission.countdown.seconds * TICK_HZ, "after the Core went live");
  assert.equal(a.sc.mission.finale, true, "the Deep Seam's last mission: its end card follows");
  const b = playLair();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("Vacant Possession: with the win held back, the countdown takes the Core rogue (rivals first) and ends in static", () => {
  const a = boot("ds-vacant-possession", (sc) => { sc.mission.countdown.seconds = 20; });
  runUntil(a.sim, a.mission, 21);
  assert.equal(a.mission.phase, "rogue");
  const owners = [];
  for (let t = 0; t < 60 * TICK_HZ && owners.length < 5; t++) {
    const before = new Map(a.sim.entities.map((e) => [e.id, e.owner]));
    a.sim.step();
    owners.push(...a.sim.events.filter((e) => e.type === "zap").map((z) => before.get(z.id)));
  }
  assert.deepEqual(owners.slice(0, 5), [1, 1, 1, 1, 1], "the Collective goes first, then the tenants");
  runUntil(a.sim, a.mission, 20 * 60);
  assert.equal(a.mission.phase, "static");
  assert.equal(a.mission.result?.ending, true);
});
