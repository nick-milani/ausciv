// M7, the Collective's Missions 8-10: Snowmelt (the Snowy: find the stranded parties, shut the Deep Seam's pumps),
// The Robot Works (the Hunter: an established base, sink the coal-loader, flatten the coal-hill HQ) and The Dugout
// (Coober Pedy: the finale, hold fifteen minutes while the Thylacine wakes). Each has a scripted win that replays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json");
const techtree = load("techtree.json");

function boot(id) {
  const sc = structuredClone(load(`scenarios/${id}.json`));
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && !p.human) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = createMission(sim, sc.mission, { me: 0 });
  sim.addController(mission.tick);
  return { sim, mission, sc };
}
const runUntil = (sim, mission, secs) => { for (let t = 0; t < secs * TICK_HZ && !mission.result; t++) sim.step(); };
const fighters = (s) => s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.weapon && !e.job && e.type !== "haul_crawler");
const at = (s, [cx, cy]) => ({ x: s.grid.ox + cx + 0.5, y: s.grid.oy + cy + 0.5 });
/** Every `every` seconds after `from`, send the player's fighters at the first target still standing. */
function assault(sim, targets, from, every = 30, min = 6) {
  sim.addController((s) => {
    if (s.tick < from * TICK_HZ || s.tick % (every * TICK_HZ)) return;
    const t = targets.map((f) => s.entities.find(f)).find(Boolean);
    const ids = fighters(s).map((e) => e.id);
    if (t && ids.length >= min) s.issue({ type: "attack", ids, target: t.id });
  });
}
const status = (a) => `objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; tick ${a.sim.tick}; ${a.mission.result?.reason || ""}`;

test("Missions 8-10 load cleanly: every building spawned, on land, no overlaps; the Collective plays them", () => {
  for (const id of ["c-snowmelt", "c-robot-works", "c-dugout"]) {
    const { sim, sc } = boot(id);
    const blds = sim.entities.filter((e) => e.kind === "building");
    assert.equal(blds.length, sc.buildings.length, `${id}: every building spawned`);
    const cells = blds.flatMap((b) => b.cells);
    assert.equal(new Set(cells).size, cells.length, `${id}: no overlapping footprints`);
    const map = load(`tactical/${sc.map}.json`), cost = Object.fromEntries(map.tables.ground.map((g) => [g.id, g.cost]));
    for (const bl of blds) assert.ok(bl.cells.every((k) => cost[map.ground[k]] > 0), `${id}: ${bl.type} on land`);
    assert.equal(sc.players[0].faction, "collective");
    assert.equal(sc.cutscenes.outro.shots.length, 3);
  }
});

// --- Mission 8: Snowmelt ----------------------------------------------------------------------------------------------

function playSnowmelt() {
  const a = boot("c-snowmelt");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["power", "refinery", "barracks", "power", "factory", "power", "defence", "power"], waves: [] }).tick);
  // The search party: the starting detachment walks to each stranded party in turn (the rangers, then the rig crew).
  const route = [["rangers", [44, 23]], ["rig_crew", [62, 58]]];
  let party = null;
  a.sim.addController((s) => {
    if (s.tick % (10 * TICK_HZ) !== TICK_HZ) return;
    party ||= fighters(s).map((e) => e.id);
    const leg = route.find(([g]) => s.entities.some((e) => e.group === g && e.owner !== 0));
    const ids = s.entities.filter((e) => e.owner === 0 && (party.includes(e.id) || e.group) && e.hp > 0).map((e) => e.id);
    if (leg && ids.length) s.issue({ type: "attackmove", ids, ...at(s, leg[1]) });
  });
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ) === 0 && s.tick > 240 * TICK_HZ) s.issue({ type: "build", owner: 0, item: "war_rig", n: 1 }); });
  assault(a.sim, [(e) => e.owner === 1 && e.type === "gas_plant"], 660, 30, 10);
  runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("Snowmelt (the Snowy, alpine): stranded parties join; a scripted win (camp, two parties found, pumps shut), the same every time", (t) => {
  const a = playSnowmelt();
  t.diagnostic(status(a));
  assert.equal(a.sim.grid.theatre, "alpine");
  assert.equal(a.sc.players[2].id, 2);
  assert.ok(a.sim.entities.some((e) => e.group === "rangers" && e.owner === 0) || a.mission.objectives.find((o) => o.id === "rescue").done, "the rangers joined");
  assert.equal(a.mission.objectives.find((o) => o.id === "rescue").done, true, "two parties found");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  const b = playSnowmelt();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 9: The Robot Works ---------------------------------------------------------------------------------------

function playRobotWorks() {
  const a = boot("c-robot-works");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["defence", "power", "barracks", "defence"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (15 * TICK_HZ) === 0 && s.tick > 10 * TICK_HZ) s.issue({ type: "build", owner: 0, item: s.tick % (45 * TICK_HZ) ? "war_rig" : "heavy_infantry", n: 1 }); });
  // The rocket crews go down to the beach and onto the Lease Vessel once it has parked.
  a.sim.addController((s) => {
    if (s.tick % (10 * TICK_HZ) || s.tick < 60 * TICK_HZ) return;
    const v = s.entities.find((e) => e.type === "lease_vessel" && e.owner === 1);
    const ids = s.entities.filter((e) => e.owner === 0 && e.type === "heavy_infantry").map((e) => e.id);
    if (v && ids.length) s.issue({ type: "attack", ids, target: v.id });
  });
  assault(a.sim, [(e) => e.owner === 1 && e.type === "compact_hq"], 600, 30, 16);
  runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("The Robot Works (the Hunter, coast): an established base; a scripted win (the coal-loader sunk, the HQ flattened), the same every time", (t) => {
  const a = playRobotWorks();
  t.diagnostic(status(a));
  assert.equal(a.sim.grid.theatre, "coast");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  const b = playRobotWorks();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 10: The Dugout -------------------------------------------------------------------------------------------

function playDugout() {
  const a = boot("c-dugout");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["defence", "power", "defence", "power", "defence"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ) === 0 && s.tick > 10 * TICK_HZ) s.issue({ type: "build", owner: 0, item: s.tick % (40 * TICK_HZ) ? "war_rig" : "heavy_infantry", n: 1 }); });
  // The reserve by the Core: every ten seconds the idle fighters go for the nearest raider inside 18 km of it.
  a.sim.addController((s) => {
    if (s.tick % (10 * TICK_HZ)) return;
    const core = s.entities.find((e) => e.type === "mythic_core" && e.owner === 0);
    if (!core) return;
    const d = (e) => Math.hypot(e.x - core.x, e.y - core.y);
    const foe = s.entities.filter((e) => e.owner === 1 && e.kind !== "building" && d(e) < 18).sort((p, q) => d(p) - d(q) || p.id - q.id)[0];
    const ids = fighters(s).filter((e) => !e.target).map((e) => e.id);
    if (foe && ids.length) s.issue({ type: "attackmove", ids, x: foe.x, y: foe.y });
  });
  runUntil(a.sim, a.mission, 20 * 60);
  return a;
}
test("The Dugout (Coober Pedy): the Thylacine countdown; the Deep Seam's columns come from the edges; hold with the Core standing to win", (t) => {
  const a = playDugout();
  t.diagnostic(status(a));
  assert.equal(a.sim.grid.theatre, "desert");
  assert.equal(a.sc.mission.countdown.label, "The Thylacine");
  assert.ok(!a.sc.mission.finale, "the lead wires the ending");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  assert.ok(a.sim.entities.some((e) => e.type === "mythic_core" && e.owner === 0), "the Core stands");
  const b = playDugout();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("The Dugout: losing the Core loses at once", () => {
  const a = boot("c-dugout");
  runUntil(a.sim, a.mission, 1);
  const core = a.sim.entities.find((e) => e.type === "mythic_core");
  a.sim.damage(core, core.hp + 1, { owner: 1, kind: "shell", from: 0 });
  runUntil(a.sim, a.mission, 2);
  assert.equal(a.mission.result?.won, false);
});
