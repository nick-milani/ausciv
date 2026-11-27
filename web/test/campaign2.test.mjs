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
