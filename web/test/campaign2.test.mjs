// Mission 2 on both sides (M7): the Collective's Spodumene (Greenbushes, the forest theatre) and the Deep Seam's
// Offshore (the Burrup), plus the campaign list in data/campaigns.json.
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
/** Every `every` seconds after `from`, send the player's idle-or-not fighters at the first target still standing. */
function assault(sim, targets, from, every = 30, min = 6) {
  sim.addController((s) => {
    if (s.tick < from * TICK_HZ || s.tick % (every * TICK_HZ)) return;
    const t = targets.map((f) => s.entities.find(f)).find(Boolean);
    const ids = s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.weapon && !e.job).map((e) => e.id);
    if (t && ids.length >= min) s.issue({ type: "attack", ids, target: t.id });
  });
}

test("campaigns.json: ten missions a side, numbered in order; every built one has a scenario that loads cleanly", () => {
  const c = load("campaigns.json");
  for (const side of ["collective", "deepseam"]) {
    const ms = c[side].missions;
    assert.equal(ms.length, 10, `${side}: ten missions`);
    assert.deepEqual(ms.map((m) => m.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const m of ms.filter((q) => q.id)) {
      const { sim, sc } = boot(m.id);
      const blds = sim.entities.filter((e) => e.kind === "building");
      assert.equal(blds.length, sc.buildings.length, `${m.id}: every building spawned`);
      const cells = blds.flatMap((b) => b.cells);
      assert.equal(new Set(cells).size, cells.length, `${m.id}: no overlapping footprints`);
      const map = load(`tactical/${sc.map}.json`), cost = Object.fromEntries(map.tables.ground.map((g) => [g.id, g.cost]));
      for (const bl of blds) if (!techtree.buildings[bl.type].water) assert.ok(bl.cells.every((k) => cost[map.ground[k]] > 0), `${m.id}: ${bl.type} on land`);
      assert.equal(sc.players[0].faction === "deepseam" ? "deepseam" : "collective", side === "deepseam" ? "deepseam" : "collective", `${m.id}: played by its own side`);
    }
  }
});

test("every campaign mission ends the same way: a briefing memo before, a win title, and an outro cutscene after", () => {
  const c = load("campaigns.json");
  for (const side of ["collective", "deepseam"]) for (const m of c[side].missions) {
    const sc = load(`scenarios/${m.id}.json`);
    assert.ok(sc.briefing?.memo?.length, `${m.id}: a briefing memo`);
    assert.ok(sc.mission?.winTitle, `${m.id}: a win title`);
    assert.ok(sc.cutscenes?.outro?.shots?.length, `${m.id}: an outro`);
  }
});

function playSpodumene() {
  const a = boot("c-spodumene");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["power", "refinery", "barracks", "power", "lab", "factory", "fab", "power", "defence", "refinery", "power"], waves: [] }).tick);
  assault(a.sim, [(e) => e.owner === 1 && e.type === "export_terminal"], 480);
  runUntil(a.sim, a.mission, 25 * 60);
  return a;
}
test("Spodumene (Greenbushes, forest): a scripted win (camp, refinery, Battery Fab, the wharf burnt), the same every time", () => {
  const a = playSpodumene();
  assert.equal(a.sim.grid.theatre, "forest");
  assert.equal(a.mission.result?.won, true, `won (objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")})`);
  const b = playSpodumene();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

function playOffshore() {
  const a = boot("ds-offshore");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["factory", "power", "kennel", "defence", "power"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ)) return; // keep three trucks hauling; spend the rest on drill tanks
    const P = s.players[0], trucks = s.entities.filter((e) => e.owner === 0 && e.type === "armoured_truck").length;
    if (trucks < 3) s.issue({ type: "build", owner: 0, item: "armoured_truck", n: 1 });
    else if (P.credits > 1100 && s.tick > 60 * TICK_HZ) s.issue({ type: "build", owner: 0, item: "drill_tank", n: 1 }); });
  assault(a.sim, [(e) => e.owner === 1 && e.type === "lighthouse", (e) => e.owner === 1 && e.type === "site_office"], 360, 30, 10);
  runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("Offshore (the Burrup): a scripted win (lighthouse out, Site Office down, the gas instalment shipped), the same every time", () => {
  const a = playOffshore();
  assert.equal(a.mission.result?.won, true, `won (objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; tick ${a.sim.tick})`);
  const b = playOffshore();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 3 ------------------------------------------------------------------------------------------------------------

test("hold: a condition must stay true for its whole time; a break starts the clock again", () => {
  const { sim } = boot("c-factory-coast");
  const m = createMission(sim, { objectives: [
    { id: "two", text: "", when: { hold: { when: { owns: { role: "fab", count: 2 } }, seconds: 10 } } },
    { id: "three", text: "", when: { hold: { when: { owns: { role: "fab", count: 3 } }, seconds: 1 } } },
  ] }, { me: 0 });
  sim.addController(m.tick);
  for (let t = 0; t < 8 * TICK_HZ; t++) sim.step();
  assert.equal(m.objectives[0].done, false, "not yet ten seconds");
  for (let t = 0; t < 4 * TICK_HZ; t++) sim.step();
  assert.equal(m.objectives[0].done, true, "held ten seconds");
  assert.equal(m.objectives[1].done, false, "never true, never held");
});

function playFactoryCoast() {
  const a = boot("c-factory-coast");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["fab", "barracks", "factory", "power", "defence", "defence", "power"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ) === 0 && s.tick > 30 * TICK_HZ) s.issue({ type: "build", owner: 0, item: s.tick % (40 * TICK_HZ) ? "war_rig" : "security_crew", n: 1 }); });
  assault(a.sim, [(e) => e.owner === 1 && e.type === "export_terminal"], 420, 30, 8);
  runUntil(a.sim, a.mission, 25 * 60);
  return a;
}
test("The Factory Coast (Kwinana): a scripted win (three fabs held five minutes, both loading bays sunk), the same every time", () => {
  const a = playFactoryCoast();
  assert.equal(a.sim.grid.theatre, "coast");
  assert.equal(a.mission.result?.won, true, `won (objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; tick ${a.sim.tick})`);
  const b = playFactoryCoast();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

function playWetSeason() {
  const a = boot("ds-wet-season");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["factory", "power", "kennel", "defence", "power"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ)) return;
    const P = s.players[0], trucks = s.entities.filter((e) => e.owner === 0 && e.type === "armoured_truck").length;
    if (trucks < 3) s.issue({ type: "build", owner: 0, item: "armoured_truck", n: 1 });
    else if (P.credits > 1100 && s.tick > 60 * TICK_HZ) s.issue({ type: "build", owner: 0, item: "drill_tank", n: 1 }); });
  assault(a.sim, [(e) => e.owner === 1 && e.type === "lighthouse", (e) => e.owner === 1 && e.type === "site_office"], 360, 30, 10);
  runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("Wet Season (Darwin): storms cut sight on schedule; a scripted win (lighthouse, Site Office, instalment), the same every time", () => {
  const a = playWetSeason();
  assert.equal(a.sim.grid.theatre, "tropics");
  assert.equal(a.mission.result?.won, true, `won (objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; tick ${a.sim.tick})`);
  const b = playWetSeason();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("storms: sight shrinks while one blows (scenario.weather), with storm events at each edge", () => {
  const { sim } = boot("ds-wet-season");
  const seen = [];
  const vis = () => sim.fog[0].visible.reduce((a, v) => a + v, 0);
  let before = 0, during = 0;
  for (let t = 0; t < 130 * TICK_HZ; t++) { sim.step(); seen.push(...sim.events.filter((e) => e.type === "storm").map((e) => e.on));
    if (t === 100 * TICK_HZ) before = vis(); if (t === 128 * TICK_HZ) during = vis(); }
  assert.deepEqual(seen, [true]);
  assert.ok(sim.storm && during < before * 0.6, `sight cut (${before} → ${during} cells)`);
});

test("the tech ladder: Mission 1 can't build a Battery Fab or a Data Centre yet (locked, with why), Mission 2 can build the fab", () => {
  const a = boot("mission1");
  const fab = a.sim.options(0).find((o) => o.item === "battery_fab");
  assert.equal(fab.status, "locked");
  assert.match(fab.reason, /Not yet/);
  assert.equal(a.sim.prereqsMet(0, "data_centre"), false);
  const b = boot("c-spodumene");
  assert.notEqual(b.sim.options(0).find((o) => o.item === "battery_fab").reason.slice(0, 7), "Not yet");
  assert.match(b.sim.options(0).find((o) => o.item === "data_centre").reason, /Not yet/);
});
