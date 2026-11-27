// M7 mission mechanics: stranded units that join you, timed or triggered reinforcements, unit groups (escorts) and
// the `group` / `not` conditions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createMission } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const base = (extra = {}) => ({
  players: [{ id: 0, faction: "collective" }, { id: 1, faction: "deepseam" }, { id: 2, faction: "collective", team: 0 }],
  units: [{ type: "ute", owner: 0, cell: [40.5, 60.5] }], ...extra,
});
const make = (sc, mission) => {
  const sim = createSim({ map: load("tactical/pilbara.json"), unitTypes: load("units.json"), techtree: load("techtree.json"), scenario: sc, seed: 3 });
  const m = createMission(sim, mission, { me: 0 }); sim.addController(m.tick);
  return { sim, m };
};

test("stranded units join the player whose unit comes near (the whole group at once), and not before", () => {
  const { sim } = make(base({ units: [{ type: "ute", owner: 0, cell: [40.5, 60.5] }, { type: "security_crew", owner: 2, joins: 0, group: "squad", cell: [52.5, 60.5], count: 3 }] }), { objectives: [{ id: "x", text: "", when: { after: 999 } }] });
  for (let t = 0; t < 40; t++) sim.step();
  assert.equal(sim.entities.filter((e) => e.owner === 0).length, 1, "too far: nobody joined");
  const ute = sim.entities.find((e) => e.type === "ute");
  sim.issue({ type: "move", ids: [ute.id], x: sim.grid.ox + 50, y: sim.grid.oy + 60.5 });
  const seen = [];
  for (let t = 0; t < 20 * TICK_HZ; t++) { sim.step(); seen.push(...sim.events.filter((e) => e.type === "joined")); }
  assert.equal(sim.entities.filter((e) => e.owner === 0).length, 4, "the squad joined");
  assert.equal(seen.length, 1, "one join event for the group");
});

test("reinforcements arrive on time or after an objective; group and not conditions count them", () => {
  const { sim, m } = make(base(), {
    objectives: [{ id: "a", text: "", when: { after: 5 } }, { id: "b", text: "", when: { group: { name: "convoy", count: 2, at: [60, 60], r: 6 } } }],
    reinforcements: [{ after: "a", owner: 0, cell: [58, 60], units: [["haul_crawler", 2]], group: "convoy", say: "Convoy here" }, { at: 2, owner: 1, cell: [80, 60], units: [["drill_tank", 1]] }],
  });
  for (let t = 0; t < 3 * TICK_HZ; t++) sim.step();
  assert.equal(sim.entities.filter((e) => e.type === "drill_tank").length, 1, "timed reinforcements");
  assert.ok(!sim.entities.some((e) => e.group === "convoy"));
  for (let t = 0; t < 4 * TICK_HZ; t++) sim.step();
  assert.equal(sim.entities.filter((e) => e.group === "convoy").length, 2, "triggered by objective a");
  for (let t = 0; t < 2 * TICK_HZ; t++) sim.step();
  assert.equal(m.objectives.find((o) => o.id === "b").done, true, "the convoy is in the circle");
  assert.ok(m.check({ not: { group: { name: "convoy", count: 3 } } }));
});
