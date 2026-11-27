// Bugs found playtesting (after M7): crowds jamming on one point, and a captured outpost counting as a base.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json"), techtree = load("techtree.json");
const boot = (id) => { const sc = structuredClone(load(`scenarios/${id}.json`)); return createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree }); };

test("jam breaker: a crowd sent to one point settles round it instead of shoving for ever", () => {
  const sim = boot("ds-mission1");
  const hq = sim.entities.find((e) => e.owner === 0 && e.kind === "building");
  const [x, y] = [hq.x + 7, hq.y + 3];
  const crowd = [];
  for (let k = 0; k < 24; k++) { // two rings of tanks and soldiers, every one ordered to the same spot
    const a = (k / 12) * Math.PI * 2, r = k < 12 ? 2.5 : 4;
    crowd.push(sim.spawn({ type: k % 2 ? "drill_tank" : "private_security", owner: 0, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }));
  }
  for (let k = 0; k < 4; k++) for (const e of crowd) if (!e.moving) sim.issue({ type: "move", owner: 0, ids: [e.id], x, y });
  for (let t = 0; t < 20 * TICK_HZ; t++) {
    sim.step();
    if (t % (2 * TICK_HZ) === 0) for (const e of crowd) if (e.moving) sim.issue({ type: "move", owner: 0, ids: [e.id], x, y }); // a player re-clicking
  }
  const still = crowd.filter((e) => e.hp > 0 && e.moving);
  assert.ok(still.length <= 2, `${still.length} of ${crowd.length} still pressing on the point after 20 s`);
});

test("a building captured on a no-base mission is an outpost: losing it is not losing", () => {
  const sim = boot("ds-portland");
  const P = sim.players[0];
  const b = sim.entities.find((e) => e.kind === "building" && e.owner !== 0 && sim.tech.buildings[e.type]?.role !== "hq");
  for (let t = 0; t < 20; t++) sim.step();
  b.owner = 0; // as a lobbyist's capture leaves it
  for (let t = 0; t < 20; t++) sim.step();
  sim.damage(b, b.hp + 1, { owner: 1, kind: "shell", from: 0 });
  for (let t = 0; t < 40; t++) sim.step();
  assert.ok(!P.defeated, "the army is still out there");
  // A base it started with still counts: wipe ds-mission1's and the player is beaten.
  const s2 = boot("ds-mission1");
  for (let t = 0; t < 20; t++) s2.step();
  for (const e of [...s2.entities]) if (e.owner === 0 && e.kind === "building") s2.damage(e, e.hp + 1, { owner: 1, kind: "shell", from: 0 });
  for (let t = 0; t < 40; t++) s2.step();
  assert.ok(s2.players[0].defeated, "lost the base it started with");
});

test("no dead ends on the Deep Seam side either: no trucks and no money, the export terminal sends a free one", () => {
  const sim = boot("ds-mission1");
  const P = sim.players[0];
  for (const e of [...sim.entities]) if (e.owner === 0 && e.type === "armoured_truck") sim.damage(e, e.hp + 1, { owner: 1, kind: "shell", from: 0 });
  P.credits = 0;
  for (let t = 0; t < (techtree.economy.free_crawler_after + 3) * TICK_HZ; t++) sim.step();
  assert.ok(sim.entities.some((e) => e.owner === 0 && e.type === "armoured_truck"), "a lifeline truck arrived");
  // An enemy AI with a terminal gets no lifeline.
  const enemy = Object.values(sim.players).find((q) => !q.human && sim.entities.some((e) => e.owner === q.id && e.type === "export_terminal"));
  if (enemy) {
    for (const e of [...sim.entities]) if (e.owner === enemy.id && e.type === "armoured_truck") sim.damage(e, e.hp + 1, { owner: 0, kind: "shell", from: 0 });
    enemy.credits = 0;
    for (let t = 0; t < (techtree.economy.free_crawler_after + 3) * TICK_HZ; t++) sim.step();
    assert.ok(!sim.entities.some((e) => e.owner === enemy.id && e.type === "armoured_truck"), "the enemy got none");
  }
});

test("unit cap: at economy.unit_cap a finished unit waits in the factory, the menu says why, and it comes out when there is room", () => {
  const sim = boot("ds-mission1");
  const cap = techtree.economy.unit_cap;
  assert.ok(cap >= 50, "a cap is set");
  const P = sim.players[0];
  const hq = sim.entities.find((e) => e.owner === 0 && e.kind === "building");
  if (!sim.entities.some((e) => e.owner === 0 && e.type === "security_office")) { // a barracks to train from
    const g = sim.grid;
    outer: for (let r = 3; r < 20; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const cx = Math.round(hq.x - g.ox) + dx, cy = Math.round(hq.y - g.oy) + dy;
      if (sim.canPlace(0, "security_office", cx, cy).ok) { sim.spawnBuilding({ type: "security_office", owner: 0, cx, cy }); break outer; }
    }
  }
  const filler = [];
  while (sim.unitCount(0) < cap) filler.push(sim.spawn({ type: "private_security", owner: 0, x: hq.x + 6 + (filler.length % 10) * 0.4, y: hq.y + 6 + Math.floor(filler.length / 10) * 0.4 }));
  const opt = sim.options(0).find((o) => o.item === "private_security");
  assert.equal(opt.status, "locked");
  assert.match(opt.reason, /Unit limit/, JSON.stringify(opt));
  P.credits = 5000;
  sim.issue({ type: "build", owner: 0, item: "private_security" });
  let capEvent = false;
  for (let t = 0; t < 30 * TICK_HZ; t++) { sim.step(); if (sim.events.some((e) => e.type === "unit-cap" && e.owner === 0)) capEvent = true; }
  assert.equal(sim.unitCount(0), cap, "nothing came out over the cap");
  assert.ok(capEvent, "it said so");
  sim.damage(filler[0], filler[0].hp + 1, { owner: 1, kind: "shell", from: 0 });
  for (let t = 0; t < 3 * TICK_HZ; t++) sim.step();
  assert.equal(sim.unitCount(0), cap, "the waiting unit took the free place");
});

test("ore running out is never silent: the last of a field says 'depleted', and a harvester with nowhere to dig says so", () => {
  const sim = boot("ds-mission1");
  const truck = sim.entities.find((e) => e.owner === 0 && e.job);
  // Leave a single cell of ore, right under the truck.
  const c = sim.grid.cellAt(truck.x, truck.y);
  for (let k = 0; k < sim.ore.amount.length; k++) { sim.ore.amount[k] = 0; sim.ore.kind[k] = 0; }
  sim.ore.amount[c] = 30; sim.ore.kind[c] = 1;
  truck.job.state = "mine"; truck.moving = false; truck.path = null;
  const seen = new Set();
  for (let t = 0; t < 20 * TICK_HZ; t++) { sim.step(); for (const e of sim.events) if (e.owner === 0) seen.add(e.type); }
  assert.ok(seen.has("ore-depleted"), "the field said it ran dry");
  assert.ok(seen.has("no-ore"), "the idle harvester said it had nowhere to go");
});

test("brownout: short of power, buildings that draw it slowly lose health, never below the floor; with power, none", () => {
  const sim = boot("ds-mission1");
  const P = sim.players[0], eco = techtree.economy;
  const users = sim.entities.filter((e) => e.owner === 0 && e.kind === "building" && (sim.tech.buildings[e.type].power || 0) < 0);
  const makers = sim.entities.filter((e) => e.owner === 0 && e.kind === "building" && (sim.tech.buildings[e.type].power || 0) > 0);
  assert.ok(users.length && makers.length);
  for (let t = 0; t < 5 * TICK_HZ; t++) sim.step();
  assert.ok(users.every((e) => e.hp === e.maxHp), "powered: no wear");
  // Knock out the plants (but keep the HQ, which makes power too): the base runs short.
  for (const e of makers) if (sim.tech.buildings[e.type].role === "power") sim.damage(e, e.hp + 1, { owner: 1, kind: "shell", from: 0 });
  for (let t = 0; t < 2; t++) sim.step();
  assert.ok(P.power.ratio < 1, `short of power (${P.power.ratio})`);
  const before = users.map((e) => e.hp);
  for (let t = 0; t < 20 * TICK_HZ; t++) sim.step();
  assert.ok(users.some((e, i) => e.hp < before[i]), "they wear down");
  for (let t = 0; t < 900 * TICK_HZ; t++) sim.step();
  for (const e of users) if (e.hp > 0) assert.ok(e.hp >= e.maxHp * eco.brownout_floor - 1e-6, `${e.type} kept above the floor`);
  assert.ok(users.some((e) => e.hp > 0 && Math.abs(e.hp - e.maxHp * eco.brownout_floor) < 1), "and reach it, given time");
});
