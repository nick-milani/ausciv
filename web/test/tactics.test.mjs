// The Attack command (game/tactics.js), headless: threats before buildings, towers before the HQ, power before the
// factory, fire spread against overkill, counters, a manual order cancelling the assault, an assault army taking a
// small base apart, and a deterministic replay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { assign, nextObjective, threatsTo, ASSAULT_EVERY } from "../js/game/tactics.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const map = load("tactical/pilbara.json");
const units = load("units.json");
const techtree = load("techtree.json");

/** Open Pilbara ground: our units round (40, 60), theirs east of them; the battlefield revealed for player 0. */
function field({ ours = [], theirs = [], buildings = [], seed = 5 }) {
  return createSim({
    map, unitTypes: units, techtree, seed,
    scenario: {
      players: [{ id: 0, faction: "collective", human: true }, { id: 1, faction: "compact" }],
      reveal: [[50, 60, 20]],
      units: [...ours.map(([type, n = 1, cell = [40.5, 60.5]]) => ({ type, owner: 0, cell, count: n })),
              ...theirs.map(([type, n = 1, cell = [47.5, 60.5]]) => ({ type, owner: 1, cell, count: n }))],
      buildings: buildings.map(([type, cell]) => ({ type, owner: 1, cell })),
    },
  });
}
const mine = (sim) => sim.entities.filter((e) => e.owner === 0 && e.kind !== "building");
const byId = (sim, id) => sim.entities.find((e) => e.id === id);
const assault = (sim, ids = mine(sim).map((e) => e.id)) => sim.issue({ type: "assault", ids });
/** Step until the army's first plan has been applied (plans run at tick % ASSAULT_EVERY === 5). */
const firstPlan = (sim) => { for (let t = 0; t < ASSAULT_EVERY + 2; t++) sim.step(); };
const targetsOf = (sim) => mine(sim).filter((e) => e.order?.type === "attack").map((e) => byId(sim, e.order.target)?.type);

test("threats first: the guards are shot before the tower block behind them", () => {
  const sim = field({ ours: [["war_rig", 4]], theirs: [["private_security", 3]], buildings: [["compact_hq", [52, 58]]] });
  assault(sim);
  firstPlan(sim);
  const t = targetsOf(sim);
  assert.equal(t.length, 4, "every rig has a target");
  assert.ok(t.every((x) => x === "private_security"), `targets: ${t}`);
});

test("a gun tower in reach is a threat and goes before the HQ", () => {
  const sim = field({ ours: [["war_rig", 3], ["heavy_infantry", 3]], buildings: [["compact_hq", [49, 58]], ["gas_plant", [49, 62]], ["gun_tower", [46, 60]]] });
  assault(sim);
  firstPlan(sim);
  const t = targetsOf(sim);
  assert.ok(t.length > 0 && t.every((x) => x === "gun_tower"), `targets: ${t}`);
});

test("with nothing shooting back: power before the factory, the factory before the HQ", () => {
  const sim = field({ ours: [["war_rig", 2]], buildings: [["compact_hq", [56, 58]], ["motor_pool", [56, 62]], ["gas_plant", [56, 66]]] });
  firstPlan(sim);
  const army = mine(sim), enemies = sim.entities.filter((e) => e.owner === 1);
  assert.equal(threatsTo(sim, army, enemies).length, 0);
  assert.equal(nextObjective(sim, army, enemies).type, "gas_plant");
  sim.entities.splice(sim.entities.indexOf(enemies.find((e) => e.type === "gas_plant")), 1);
  assert.equal(nextObjective(sim, army, sim.entities.filter((e) => e.owner === 1)).type, "motor_pool");
  assault(sim);
  firstPlan(sim);
  for (const u of mine(sim)) assert.ok(["attack", "attackmove"].includes(u.order?.type), "the army moves on the objective");
});

test("fire spreads: no guard has much more damage coming than it has hp while another goes free", () => {
  const sim = field({ ours: [["war_rig", 10]], theirs: [["private_security", 3]] });
  firstPlan(sim);
  const army = mine(sim), threats = sim.entities.filter((e) => e.owner === 1);
  const plan = assign(sim, army, threats, army);
  const per = new Map();
  for (const [uid, t] of plan) {
    const u = byId(sim, uid), w = u.weapon;
    per.set(t.id, (per.get(t.id) || 0) + w.damage * w.rof * w.vs[t.armour]);
  }
  assert.equal(per.size, 3, "every guard is under fire");
  const oneRig = 20 * 1.3 * 1.5;
  for (const t of threats) assert.ok(per.get(t.id) <= t.hp * 1.5 + oneRig * 2, `${per.get(t.id)} on ${t.hp} hp`);
});

test("counters: flame rigs take the infantry, rocket infantry take the drill-tank", () => {
  const sim = createSim({
    map, unitTypes: units, techtree, seed: 3,
    scenario: {
      players: [{ id: 0, faction: "collective", human: true }, { id: 1, faction: "deepseam" }],
      reveal: [[45, 60, 15]],
      units: [{ type: "war_rig", owner: 0, cell: [40.5, 59.5], count: 2 }, { type: "heavy_infantry", owner: 0, cell: [40.5, 61.5], count: 2 },
              { type: "private_security", owner: 1, cell: [45.5, 59.5], count: 2 }, { type: "drill_tank", owner: 1, cell: [45.5, 61.5] }],
    },
  });
  firstPlan(sim);
  const army = mine(sim), threats = sim.entities.filter((e) => e.owner === 1);
  const plan = assign(sim, army, threats, army);
  for (const u of army) {
    const t = plan.get(u.id);
    if (u.type === "war_rig") assert.equal(t.type, "private_security", "rigs burn infantry");
    else assert.equal(t.type, "drill_tank", "rockets hit armour");
  }
});

test("a manual order takes a unit off assault; the tactics' own orders do not", () => {
  const sim = field({ ours: [["war_rig", 3]], theirs: [["private_security", 2]] });
  assault(sim);
  firstPlan(sim);
  assert.ok(mine(sim).every((e) => e.assault), "on assault after the tactics' own attack orders");
  const [a] = mine(sim);
  sim.issue({ type: "move", ids: [a.id], x: a.x - 3, y: a.y });
  sim.step();
  assert.equal(a.assault, false, "the player's move cancels it");
  assert.ok(mine(sim).filter((e) => e !== a).every((e) => e.assault), "the rest stay on assault");
});

/** A small Compact base and its guards, and an assault army; run until the base is gone. */
function baseRaid(seed = 5) {
  const sim = field({
    seed,
    ours: [["war_rig", 6, [38.5, 60.5]], ["heavy_infantry", 6, [38.5, 63.5]], ["security_crew", 4, [36.5, 61.5]]],
    theirs: [["private_security", 4, [50.5, 60.5]]],
    buildings: [["compact_hq", [54, 58]], ["gas_plant", [54, 62]], ["gun_tower", [51, 57]], ["security_office", [57, 61]]],
  });
  assault(sim);
  const kills = [];
  for (let t = 0; t < 300 * TICK_HZ; t++) {
    sim.step();
    for (const ev of sim.events) if (ev.type === "death" && ev.owner === 1) kills.push(ev.item);
    if (!sim.entities.some((e) => e.owner === 1)) break;
  }
  return { sim, kills };
}

test("an army on assault takes a small base apart: guards and tower first, the HQ last", () => {
  const { sim, kills } = baseRaid();
  assert.ok(!sim.entities.some((e) => e.owner === 1), `still standing: ${sim.entities.filter((e) => e.owner === 1).map((e) => e.type)}`);
  const at = (type) => kills.lastIndexOf(type);
  assert.ok(at("gun_tower") < at("compact_hq"), `order: ${kills.join(", ")}`);
  assert.ok(at("gas_plant") < at("compact_hq"), "power before the HQ");
  assert.equal(kills.at(-1), "compact_hq", "the HQ goes last");
  assert.ok(mine(sim).length >= 8, `the army survives (${mine(sim).length} left)`);
});

test("replay: an assault is deterministic", () => {
  const a = baseRaid(9), b = baseRaid(9);
  assert.equal(a.sim.tick, b.sim.tick);
  assert.equal(a.sim.hash(), b.sim.hash());
  assert.deepEqual(a.kills, b.kills);
});
