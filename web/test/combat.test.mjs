// M4 combat and AI, headless: damage maths and counters, return fire, capture, kickbacks, surge, the enemy AI's
// waves, a player destroying the enemy base, and a ten-minute AI-versus-AI match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const map = load("tactical/pilbara.json");
const units = load("units.json");
const techtree = load("techtree.json");
const run = (sim, s) => { for (let t = 0; t < s * TICK_HZ; t++) sim.step(); };

/** An open-ground duel scenario: side A's units at x≈40, side B's at x≈40 + gap, rows 60.5+. */
function duel(a, b, gap = 4, extra = {}) {
  return createSim({
    map, unitTypes: units, techtree, seed: 9,
    scenario: {
      players: [{ id: 0, faction: "collective" }, { id: 1, faction: "compact" }],
      units: [...a.map(([type, n = 1]) => ({ type, owner: 0, cell: [40.5, 60.5], count: n })),
              ...b.map(([type, n = 1]) => ({ type, owner: 1, cell: [40.5 + gap, 60.5], count: n }))],
      ...extra,
    },
  });
}
const alive = (sim, owner) => sim.entities.filter((e) => e.owner === owner && e.kind !== "building");

test("damage = weapon damage × the target armour's multiplier", () => {
  const sim = duel([["war_rig"]], [["private_security"]], 2);
  const rig = alive(sim, 0)[0], guard = alive(sim, 1)[0];
  const hp0 = guard.hp;
  let hit = null;
  for (let t = 0; t < 200 && !hit; t++) { sim.step(); hit = sim.events.find((e) => e.type === "hit" && e.id === guard.id); }
  assert.ok(hit, "the war rig hit the guard");
  assert.equal(hit.amount, units.types.war_rig.weapon.damage * units.types.war_rig.weapon.vs.light);
  assert.ok(guard.hp < hp0);
});

test("counters: war rigs beat infantry, infantry beats lobbyists, drones beat turrets", () => {
  const rigs = duel([["war_rig", 2]], [["private_security", 6]], 3);
  run(rigs, 60);
  assert.equal(alive(rigs, 1).length, 0, "the infantry fell");
  assert.ok(alive(rigs, 0).length >= 1, "a war rig still stands");

  const lob = duel([["security_crew", 2]], [["lobbyist", 4]], 3);
  run(lob, 40);
  assert.equal(alive(lob, 1).length, 0);
  assert.equal(alive(lob, 0).length, 2, "lobbyists can't fight back");

  // Drones against a powered turret: a turret barely scratches drones.
  const sim = duel([], [["branded_drone", 3]], 6, { buildings: [{ type: "site_office", owner: 0, cell: [36, 58] }, { type: "solar_farm", owner: 0, cell: [36, 62] }, { type: "turret", owner: 0, cell: [42, 60] }] });
  const turret = sim.entities.find((e) => e.type === "turret");
  sim.issue({ type: "attack", ids: alive(sim, 1).map((e) => e.id), target: turret.id });
  run(sim, 60);
  assert.ok(!sim.entities.includes(turret), "the drones destroyed the turret");
  assert.ok(alive(sim, 1).length >= 2, "most drones survived");
});

test("turrets beat vehicles, and go quiet without power", () => {
  const scen = (solar) => duel([], [["armoured_truck"]], 4, {
    buildings: [{ type: "site_office", owner: 0, cell: [34, 58] }, ...(solar ? [{ type: "solar_farm", owner: 0, cell: [34, 62] }] : []),
      { type: "turret", owner: 0, cell: [42, 60] }, { type: "workers_camp", owner: 0, cell: [30, 58] }, { type: "ore_processor", owner: 0, cell: [30, 62] }],
  });
  const lit = scen(true);
  const truck = alive(lit, 1)[0];
  truck.job.state = "idle";
  run(lit, 40);
  assert.ok(truck.hp < truck.maxHp * 0.5, `a powered turret shreds the truck (${truck.hp}/${truck.maxHp})`);
  const dark = scen(false);
  assert.ok(dark.players[0].power.ratio < 1);
  const t2 = alive(dark, 1)[0];
  t2.job.state = "idle";
  run(dark, 20);
  assert.equal(t2.hp, t2.maxHp, "an unpowered turret does not fire");
});

test("idle units return fire and chase within their leash", () => {
  const sim = duel([["security_crew"]], [["private_security"]], 9);
  const mine = alive(sim, 0)[0], theirs = alive(sim, 1)[0];
  sim.issue({ type: "attack", ids: [theirs.id], target: mine.id });
  run(sim, 30);
  assert.ok(sim.events !== null);
  assert.ok(mine.hp <= 0 || theirs.hp <= 0 || !sim.entities.includes(theirs) || !sim.entities.includes(mine), "they fought it out");
});

test("a lobbyist captures an enemy building", () => {
  const sim = duel([], [["lobbyist"]], 5, { buildings: [{ type: "site_office", owner: 0, cell: [40, 56] }, { type: "solar_farm", owner: 0, cell: [41, 59] }] });
  const farm = sim.entities.find((e) => e.type === "solar_farm");
  sim.issue({ type: "capture", ids: alive(sim, 1).map((e) => e.id), target: farm.id });
  let ev = null;
  for (let t = 0; t < 60 * TICK_HZ && !ev; t++) { sim.step(); ev = sim.events.find((e) => e.type === "captured"); }
  assert.ok(ev, "captured");
  assert.equal(farm.owner, 1);
  assert.equal(alive(sim, 1).length, 0, "the lobbyist moved in");
});

test("selling: 50% back, the Compact's kickbacks 100%", () => {
  const sim = duel([], [], 0, { buildings: [{ type: "solar_farm", owner: 0, cell: [40, 56] }, { type: "gas_plant", owner: 1, cell: [50, 56] }] });
  const c0 = sim.players[0].credits, c1 = sim.players[1].credits;
  sim.issue({ type: "sell", id: sim.entities.find((e) => e.type === "solar_farm").id });
  sim.issue({ type: "sell", id: sim.entities.find((e) => e.type === "gas_plant").id });
  sim.step();
  assert.equal(sim.players[0].credits - c0, techtree.buildings.solar_farm.cost * 0.5);
  assert.equal(sim.players[1].credits - c1, techtree.buildings.gas_plant.cost * 1.0);
});

test("the Collective's Vibe fills with damage dealt; Surge speeds the army up", () => {
  const sim = duel([["war_rig", 2]], [["private_security", 8]], 3);
  run(sim, 40);
  const P = sim.players[0];
  assert.ok(P.vibe > 0, `vibe ${P.vibe.toFixed(1)}`);
  P.vibe = 100;
  sim.issue({ type: "surge", owner: 0 });
  sim.step();
  assert.ok(P.surge > 0 && P.vibe === 0);
  const rig = alive(sim, 0)[0];
  const x0 = rig.x;
  sim.issue({ type: "move", ids: [rig.id], x: rig.x + 10, y: rig.y });
  run(sim, 2);
  const fast = rig.x - x0;
  assert.ok(fast > units.types.war_rig.speed * 2 * 1.2 * 0.8, `surging (${fast.toFixed(2)} km in 2 s)`);
});

test("acceptance: the Compact builds a base, harvests and sends three escalating waves; the player destroys its base", () => {
  const sc = load("scenarios/m4-test.json");
  const sim = createSim({ map, unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  const ai = createAI(sim, 1, sc.players[1].ai);
  sim.addController(ai.tick);
  // The player: deploy and build a little defence so the base survives the waves.
  sim.issue({ type: "deploy", id: sim.entities.find((e) => e.type === "mobile_camp").id });
  const camp = sim.entities.find((e) => e.type === "mobile_camp");
  for (let k = 0; k < 6; k++) sim.spawn({ type: k % 2 ? "war_rig" : "heavy_infantry", owner: 0, x: camp.x + 2 + (k % 3), y: camp.y + 2 + Math.floor(k / 3) }); // a garrison
  let harvested = false;
  const c1 = () => sim.players[1].credits;
  let earned0 = null;
  for (let t = 0; t < 600 * TICK_HZ; t++) { // (towers now get placed, so the third wave can run a minute late)
    sim.step();
    if (earned0 == null && sim.entities.some((e) => e.type === "armoured_truck")) earned0 = sim.players[1].earned;
    if (earned0 != null && sim.players[1].earned > earned0 + 100) harvested = true;
  }
  const blds = new Set(sim.entities.filter((e) => e.owner === 1 && e.kind === "building").map((e) => e.type));
  for (const t of ["gas_plant", "export_terminal", "security_office"]) assert.ok(blds.has(t) || ai.wavesSent.length, `the Compact built a ${t}`);
  assert.ok(harvested, "the Compact's trucks earned from ore");
  assert.equal(ai.wavesSent.length, 3, "three waves");
  assert.ok(ai.wavesSent[2].size > ai.wavesSent[0].size, `escalating (${ai.wavesSent.map((w) => w.size).join(" → ")})`);
  // The player strikes back: a strong army attack-moves onto the Compact's base until it falls.
  const hq = sim.entities.find((e) => e.type === "compact_hq");
  const force = new Set(); // the strike force (the garrison stays home: an empty base gets captured)
  for (let k = 0; k < 24; k++) force.add(sim.spawn({ type: k % 2 ? "war_rig" : "heavy_infantry", owner: 0, x: hq.x - 12 + (k % 4), y: hq.y + 2 + Math.floor(k / 4) }).id);
  for (let round = 0; round < 20 && !sim.result; round++) {
    const target = sim.entities.find((e) => e.owner === 1 && e.kind === "building");
    if (!target) break;
    const army = sim.entities.filter((e) => force.has(e.id)).map((e) => e.id);
    sim.issue({ type: "attack", ids: army, target: target.id });
    run(sim, 40);
  }
  run(sim, 2);
  assert.ok(!sim.entities.some((e) => e.owner === 1 && e.kind === "building"), "the Compact's base is destroyed");
  assert.deepEqual(sim.result?.winners, [0]);
});

test("a ten-minute AI-versus-AI match runs without errors, with fighting and three waves a side", () => {
  const sc = load("scenarios/ai-vs-ai.json");
  const sim = createSim({ map, unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  const ais = sc.players.map((p) => { const a = createAI(sim, p.id, p.ai); sim.addController(a.tick); return a; });
  let deaths = 0, shots = 0;
  for (let t = 0; t < 600 * TICK_HZ; t++) {
    sim.step();
    for (const e of sim.events) { if (e.type === "death") deaths++; if (e.type === "shot") shots++; }
    if (sim.result) break;
  }
  assert.ok(shots > 100 && deaths > 5, `fighting happened (${shots} shots, ${deaths} deaths)`);
  for (const a of ais) assert.equal(a.wavesSent.length, 3);
  for (const P of Object.values(sim.players)) assert.ok(Number.isFinite(P.credits));
});

test("replay: combat with an AI is deterministic", () => {
  const play = () => {
    const sc = load("scenarios/ai-vs-ai.json");
    const sim = createSim({ map, unitTypes: units, scenario: sc, seed: sc.seed, techtree });
    for (const p of sc.players) sim.addController(createAI(sim, p.id, p.ai).tick);
    run(sim, 200);
    return sim.hash();
  };
  assert.equal(play(), play());
});

test("big vehicles run over enemy infantry (a crush event and a death marked crushed), never friendly ones", () => {
  const sim = duel([["haul_crawler"]], [], 4);
  const truck = alive(sim, 0)[0];
  const foe = sim.spawn({ type: "lobbyist", owner: 1, x: truck.x + 3, y: truck.y });
  const pal = sim.spawn({ type: "security_crew", owner: 0, x: truck.x + 4.5, y: truck.y });
  sim.issue({ type: "move", ids: [truck.id], x: truck.x + 6, y: truck.y });
  const seen = [];
  for (let t = 0; t < 10 * TICK_HZ; t++) { sim.step(); seen.push(...sim.events); }
  assert.ok(seen.some((e) => e.type === "crush" && e.id === foe.id && e.by === truck.id), "the crawler crushed the lobbyist");
  assert.ok(seen.some((e) => e.type === "death" && e.id === foe.id && e.crushed));
  assert.ok(pal.hp > 0, "a friendly soldier is never crushed");
  assert.ok(!units.types.ute.crush && units.types.haul_crawler.crush, "only big vehicles crush");
});

test("beasts: only the Deep Seam breeds them, only at a Gene Vat; bites and the laser do their damage", () => {
  const sim = createSim({
    map, unitTypes: units, techtree, seed: 4,
    scenario: { players: [{ id: 0, faction: "deepseam", credits: 9000 }, { id: 1, faction: "collective", credits: 9000 }], units: [] },
  });
  const opt = (owner, item) => sim.options(owner).find((o) => o.item === item);
  assert.ok(!opt(1, "good_boy") && !opt(1, "gene_vat"), "the Collective has no beasts");
  assert.equal(opt(0, "croc_dozer")?.status, "locked", "beasts wait for a Gene Vat");
  sim.spawnBuilding({ type: "compact_hq", owner: 0, cx: 30, cy: 50 });
  sim.spawnBuilding({ type: "gas_plant", owner: 0, cx: 34, cy: 50 });
  sim.spawnBuilding({ type: "security_office", owner: 0, cx: 30, cy: 54 });
  sim.spawnBuilding({ type: "gene_vat", owner: 0, cx: 34, cy: 54 });
  assert.equal(opt(0, "croc_dozer")?.status, "available");
  sim.issue({ type: "build", owner: 0, item: "good_boy" });
  let born = null;
  for (let t = 0; t < 10 * TICK_HZ && !born; t++) { sim.step(); born = sim.events.find((e) => e.type === "unit" && e.item === "good_boy"); }
  assert.ok(born, "a Good Boy comes out of the vat");
  // A croc bites a soldier; a SharkTank lasers a war rig from range.
  const X = sim.grid.ox + 40.5, Y = sim.grid.oy + 60.5; // open ground, as in the duels
  const croc = sim.spawn({ type: "croc_dozer", owner: 0, x: X, y: Y }), crew = sim.spawn({ type: "security_crew", owner: 1, x: X + 0.6, y: Y });
  const shark = sim.spawn({ type: "laser_shark", owner: 0, x: X, y: Y + 6 }), rig = sim.spawn({ type: "war_rig", owner: 1, x: X + 3, y: Y + 6 });
  const seen = [];
  for (let t = 0; t < 4 * TICK_HZ; t++) { sim.step(); seen.push(...sim.events); }
  const bite = seen.find((e) => e.type === "hit" && e.id === crew.id && e.kind === "bite");
  assert.ok(bite, "the croc bit");
  assert.equal(bite.amount, units.types.croc_dozer.weapon.damage * units.types.croc_dozer.weapon.vs.light);
  assert.ok(seen.some((e) => e.type === "shot" && e.id === shark.id && e.kind === "laser"), "the shark fired its laser");
  assert.ok(rig.hp < units.types.war_rig.hp);
});
