// The M3 economy, headless: deploy, prerequisites, placement, the harvest loop, the value tiers, power and a build
// order replay. The "acceptance" test plays the milestone's acceptance script start to finish.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const map = load("tactical/pilbara.json");
const units = load("units.json");
const techtree = load("techtree.json");
const scenario = load("scenarios/m3-test.json");

const newSim = (over = {}) => createSim({ map, unitTypes: units, scenario: { ...scenario, ...over }, seed: scenario.seed, techtree });
const run = (sim, seconds) => { for (let t = 0; t < seconds * TICK_HZ; t++) sim.step(); };
const mcv = (sim) => sim.entities.find((e) => e.type === "mobile_camp");
const building = (sim, type) => sim.entities.find((e) => e.kind === "building" && e.type === type);

/** The free spot nearest a building's centre where `item` can go (spiral search over top-left cells). */
function spot(sim, item, near) {
  const g = sim.grid;
  const c0 = Math.floor(near.x - g.ox), r0 = Math.floor(near.y - g.oy);
  for (let rad = 0; rad < 12; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
        if (sim.canPlace(0, item, c0 + dx, r0 + dy).ok) return [c0 + dx, r0 + dy];
      }
    }
  }
  throw new Error(`no spot for ${item}`);
}

/** Build and place a building (waits for it), next to the Site Office. */
function construct(sim, item) {
  sim.issue({ type: "build", owner: 0, item });
  sim.step();
  const q = sim.players[0].queues[techtree.buildings[item].category];
  assert.ok(q && q.item === item, `${item} started`);
  let guard = 0;
  while (!q.ready && guard++ < 200 * TICK_HZ) sim.step();
  assert.ok(q.ready, `${item} finished`);
  const [cx, cy] = spot(sim, item, building(sim, "site_office"));
  sim.issue({ type: "place", owner: 0, item, cx, cy });
  sim.step();
  assert.ok(building(sim, item), `${item} placed`);
  return building(sim, item);
}

function deploy(sim) {
  sim.issue({ type: "deploy", id: mcv(sim).id });
  sim.step();
  assert.ok(building(sim, "site_office"), "site office deployed");
}

test("the mobile camp deploys into a Site Office, which blocks its cells", () => {
  const sim = newSim();
  const m = mcv(sim);
  deploy(sim);
  assert.equal(mcv(sim), undefined);
  const so = building(sim, "site_office");
  assert.ok(Math.hypot(so.x - m.x, so.y - m.y) < 1.5);
  for (const c of so.cells) assert.equal(sim.grid.passable(c), false);
});

test("prerequisites lock the tree until their buildings stand", () => {
  const sim = newSim();
  const status = (item) => sim.options(0).find((o) => o.item === item).status;
  assert.equal(status("solar_farm"), "locked");
  deploy(sim);
  assert.equal(status("solar_farm"), "available");
  assert.equal(status("ore_processor"), "locked");
  sim.issue({ type: "build", owner: 0, item: "ore_processor" });
  run(sim, 1);
  assert.equal(sim.players[0].queues.buildings, null, "a locked item does not start");
  construct(sim, "solar_farm");
  assert.equal(status("ore_processor"), "available");
});

test("placement: not on water or rock, not off the base, not on units", () => {
  const sim = newSim();
  deploy(sim);
  const so = building(sim, "site_office");
  const g = sim.grid;
  let water = -1;
  for (let c = 0; c < g.size; c++) if (g.ground[c] === 0) { water = c; break; }
  assert.equal(sim.canPlace(0, "solar_farm", water % g.W, Math.floor(water / g.W)).reason, "Can't build on water or rock");
  assert.equal(sim.canPlace(0, "solar_farm", so.cx + 30, so.cy).reason, "Too far from your base");
  assert.equal(sim.canPlace(0, "solar_farm", so.cx, so.cy).reason, "Blocked by a building");
});

test("cancel refunds the queue", () => {
  const sim = newSim();
  deploy(sim);
  const before = sim.players[0].credits;
  sim.issue({ type: "build", owner: 0, item: "solar_farm" });
  run(sim, 2);
  assert.equal(sim.players[0].credits, before - 300);
  sim.issue({ type: "cancel", owner: 0, category: "buildings" });
  sim.step();
  assert.equal(sim.players[0].credits, before);
  assert.equal(sim.players[0].queues.buildings, null);
});

test("acceptance: camp → Site Office → Solar Farm → Ore Processor; the haul crawler harvests and credits rise", () => {
  const sim = newSim();
  deploy(sim);
  construct(sim, "solar_farm");
  construct(sim, "ore_processor");
  const truck = sim.entities.find((e) => e.type === "haul_crawler");
  assert.ok(truck, "the processor came with a haul crawler");
  const oreBefore = sim.ore.amount.reduce((a, v) => a + v, 0);
  const credits0 = sim.players[0].credits;
  const states = new Set();
  for (let t = 0; t < 150 * TICK_HZ; t++) { sim.step(); states.add(truck.job.state); }
  assert.ok(sim.ore.amount.reduce((a, v) => a + v, 0) < oreBefore - 300, "ore was mined");
  for (const s of ["seek", "goto", "mine", "return", "docking", "unload"]) assert.ok(states.has(s), `truck went through ${s}`);
  assert.ok(sim.players[0].credits > credits0 + 300, `credits rose (${credits0.toFixed(0)} → ${sim.players[0].credits.toFixed(0)})`);
});

test("value tiers: export pays 1x now, the processor 3x, a Battery Fab 10x", () => {
  const sim = newSim({ players: [{ ...scenario.players[0], credits: 20000 }, scenario.players[1]] });
  deploy(sim);
  construct(sim, "solar_farm");
  construct(sim, "solar_farm");
  const P = sim.players[0];
  const value = (stock) => {
    P.stock = stock;
    const c0 = P.credits;
    run(sim, 30);
    return (P.credits - c0) / stock;
  };
  construct(sim, "ore_processor");
  sim.issue({ type: "stop", ids: [sim.entities.find((e) => e.type === "haul_crawler").id] }); // only our stock refines
  run(sim, 1);
  assert.ok(Math.abs(value(500) - 3) < 1e-6, "refined: 3x");
  construct(sim, "solar_farm");
  construct(sim, "rd_lab");
  construct(sim, "solar_farm");
  construct(sim, "battery_fab");
  assert.ok(Math.abs(value(500) - 10) < 1e-6, "manufactured: 10x");
  // Export: a crawler unloading pays 1x at once.
  sim.issue({ type: "export", owner: 0, on: true });
  sim.step();
  const truck = sim.entities.find((e) => e.type === "haul_crawler");
  truck.job.load = 200;
  truck.job.state = "unload";
  const c0 = P.credits, s0 = P.stock;
  run(sim, 3);
  assert.ok(Math.abs(P.credits - c0 - 200) < 1e-6, "export: 200 ore paid 200 credits at once");
  assert.equal(P.stock, s0, "nothing went to the processors");
});

test("power: a shortage slows building and switches turrets off", () => {
  const sim = newSim({ players: [{ ...scenario.players[0], credits: 20000 }, scenario.players[1]] });
  deploy(sim);
  construct(sim, "solar_farm");
  construct(sim, "workers_camp");
  construct(sim, "turret");
  const P = sim.players[0];
  assert.equal(P.power.ratio, 1);
  assert.equal(building(sim, "turret").powered, true);
  const timeToBuild = (item) => {
    sim.issue({ type: "build", owner: 0, item });
    sim.step();
    let t = 0;
    while (!P.queues[techtree.buildings[item].category]?.ready) { sim.step(); t++; }
    sim.issue({ type: "cancel", owner: 0, category: techtree.buildings[item].category });
    sim.step();
    return t;
  };
  const full = timeToBuild("solar_farm");
  // Site Office 15 + one farm 100 = 115 MW; camp 20 + turret 15 + processor 40 + R&D 40 + machine shop 30 = 145 MW.
  construct(sim, "ore_processor");
  construct(sim, "rd_lab");
  construct(sim, "machine_shop");
  sim.step();
  assert.ok(P.power.ratio < 1, `short of power (${P.power.supply}/${P.power.demand})`);
  assert.equal(building(sim, "turret").powered, false);
  const slow = timeToBuild("solar_farm");
  assert.ok(slow > full * 1.2, `slower on low power (${full} → ${slow} ticks)`);
});

test("research spends Compute from a data centre", () => {
  const sim = newSim({ players: [{ ...scenario.players[0], credits: 20000 }, scenario.players[1]] });
  deploy(sim);
  for (let k = 0; k < 3; k++) construct(sim, "solar_farm");
  construct(sim, "ore_processor");
  construct(sim, "rd_lab");
  construct(sim, "data_centre");
  const P = sim.players[0];
  run(sim, 40);
  assert.ok(P.compute > 60, `compute accrued (${P.compute.toFixed(1)})`);
  const before = P.compute;
  sim.issue({ type: "build", owner: 0, item: "smelter_tuning" });
  run(sim, 20);
  assert.ok(P.researched.includes("smelter_tuning"));
  assert.ok(P.compute < before, "compute was spent");
});

test("replay: the same build order reproduces the same state", () => {
  const play = () => {
    const sim = newSim();
    deploy(sim);
    construct(sim, "solar_farm");
    construct(sim, "ore_processor");
    run(sim, 60);
    return { hash: sim.hash(), credits: sim.players[0].credits };
  };
  const a = play(), b = play();
  assert.equal(a.hash, b.hash);
  assert.equal(a.credits, b.credits);
});

test("build queues: queue several, take one off, cancel with refund, wait for money, then build in order", () => {
  const sim = createSim({ map, unitTypes: units, techtree, seed: 3, scenario: { players: [{ id: 0, faction: "collective", credits: 1000 }] } });
  sim.spawnBuilding({ type: "site_office", owner: 0, cx: 40, cy: 40 });
  sim.spawnBuilding({ type: "workers_camp", owner: 0, cx: 44, cy: 40 });
  const P = sim.players[0], cost = techtree.units.security_crew.cost;
  sim.issue({ type: "build", owner: 0, item: "security_crew", n: 4 });
  sim.step();
  assert.equal(P.queues.infantry.item, "security_crew");
  assert.equal(P.backlog.infantry.length, 3, "one in progress, three waiting");
  assert.equal(P.credits, 1000 - cost, "only the one in progress is paid for");
  assert.equal(sim.options(0).find((o) => o.item === "security_crew").queued, 4);
  sim.issue({ type: "cancel", owner: 0, category: "infantry", item: "security_crew" });
  sim.step();
  assert.equal(P.backlog.infantry.length, 2, "right-click takes one off the waiting list first");
  sim.issue({ type: "cancel", owner: 0, category: "infantry", item: "security_crew", all: true });
  sim.step();
  assert.equal(P.queues.infantry, null);
  assert.equal(P.backlog.infantry.length, 0);
  assert.equal(P.credits, 1000, "the one in progress is refunded");
  // More than we can pay for: the rest wait, and start as money arrives.
  P.credits = cost * 2;
  sim.issue({ type: "build", owner: 0, item: "security_crew", n: 3 });
  const crews = () => sim.entities.filter((e) => e.type === "security_crew").length;
  for (let t = 0; t < 20 * 60 && crews() < 2; t++) sim.step();
  assert.equal(crews(), 2);
  assert.equal(P.backlog.infantry.length + (P.queues.infantry ? 1 : 0), 1, "the third waits for money");
  P.credits += cost;
  for (let t = 0; t < 20 * 30 && crews() < 3; t++) sim.step();
  assert.equal(crews(), 3, "and builds once it can pay");
});

test("no dead end: out of crawlers and money, the processor sends a free crawler; a moved crawler goes back to mining", () => {
  const sim = newSim({ players: scenario.players.map((p) => (p.id === 0 ? { ...p, credits: 3000 } : p)) });
  deploy(sim);
  construct(sim, "solar_farm");
  construct(sim, "ore_processor");
  const crawlers = () => sim.entities.filter((e) => e.type === "haul_crawler" && e.owner === 0);
  assert.equal(crawlers().length, 1, "the processor comes with one");
  // A move order takes it off its round, until it arrives; then it mines again.
  const c = crawlers()[0];
  sim.issue({ type: "move", ids: [c.id], x: c.x + 2, y: c.y + 1 });
  run(sim, 15);
  assert.notEqual(c.job.state, "idle", "back on its round after the move");
  // Lose it with no money: a free one rolls out after free_crawler_after seconds, not before.
  sim.entities.splice(sim.entities.indexOf(c), 1);
  sim.players[0].credits = 0;
  run(sim, techtree.economy.free_crawler_after - 2);
  assert.equal(crawlers().length, 0, "not yet");
  run(sim, 3);
  assert.equal(crawlers().length, 1, "a free crawler");
  // With money for one, no gift.
  sim.entities.splice(sim.entities.indexOf(crawlers()[0]), 1);
  sim.players[0].credits = 5000;
  run(sim, techtree.economy.free_crawler_after + 5);
  assert.equal(crawlers().length, 0, "you can buy one, so you buy one");
});

test("repair: health comes back over time for credits, stalls without money, ends at full, toggles off", () => {
  const sim = newSim();
  deploy(sim);
  const so = building(sim, "site_office"), P = sim.players[so.owner], def = techtree.buildings.site_office;
  so.hp = so.maxHp * 0.5;
  const c0 = P.credits;
  sim.issue({ type: "repair", owner: so.owner, ids: [so.id] });
  run(sim, 5);
  assert.ok(so.repairing && so.hp > so.maxHp * 0.5 && so.hp < so.maxHp);
  const healed = so.hp - so.maxHp * 0.5;
  const rate = techtree.economy.repair_per_second, share = techtree.economy.repair_cost;
  assert.ok(Math.abs(healed - so.maxHp * rate * 5) < so.maxHp * rate * 0.2, "about repair_per_second of max hp a second");
  const value = def.cost || techtree.units[def.mobile].cost;
  assert.ok(c0 - P.credits > 0 && Math.abs((c0 - P.credits) - value * share * (healed / so.maxHp)) < 1, "paid pro rata");
  // Broke: it stalls (the order stays), then carries on once there is money.
  const keep = P.credits; P.credits = 0;
  const hp1 = so.hp; run(sim, 2);
  assert.equal(so.hp, hp1); assert.ok(so.repairing);
  P.credits = keep;
  run(sim, 30);
  assert.equal(so.hp, so.maxHp); assert.equal(so.repairing, false);
  assert.ok(sim.events !== undefined);
  // A toggle stops it; another enemy's order does nothing.
  so.hp = so.maxHp * 0.6;
  sim.issue({ type: "repair", owner: so.owner, ids: [so.id] }); run(sim, 1);
  sim.issue({ type: "repair", owner: so.owner, ids: [so.id] }); run(sim, 1);
  const hp2 = so.hp; run(sim, 2); assert.equal(so.hp, hp2);
  sim.issue({ type: "repair", owner: so.owner + 1, ids: [so.id] }); run(sim, 2); assert.equal(so.hp, hp2);
});
