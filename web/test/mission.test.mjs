// M5 missions, headless: objectives and their order, the cold open's autopilot and hand-over, a scripted full win of
// Mission 1 (the acceptance replay), the Deep Seam's countdown, and the ending (the Core turns on everyone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission, CORE_OWNER } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json");
const techtree = load("techtree.json");

/** Boot a scenario the way the battle mode does: AIs for computer players and autopilots, then the mission. */
function boot(id, patch = (s) => s) {
  const sc = patch(structuredClone(load(`scenarios/${id}.json`)));
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && (!p.human || p.autopilot)) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = createMission(sim, sc.mission, { me: 0 });
  sim.addController(mission.tick);
  return { sim, mission, sc };
}
const runUntil = (sim, mission, secs) => { for (let t = 0; t < secs * TICK_HZ && !mission.result; t++) sim.step(); };

test("the campaign scenarios load, and every building sits on open, unshared ground", () => {
  for (const id of ["prologue", "mission1", "ending", "ds-mission1", "portland", "ds-portland"]) {
    const { sim, sc } = boot(id);
    const blds = sim.entities.filter((e) => e.kind === "building");
    assert.equal(blds.length, sc.buildings.length, `${id}: every building spawned`);
    const cells = blds.flatMap((b) => b.cells);
    assert.equal(new Set(cells).size, cells.length, `${id}: no overlapping footprints`);
    assert.ok(sc.mission?.objectives?.length, `${id}: has objectives`);
  }
});

test("objectives: conditions, `after` ordering and the objective events", () => {
  const { sim, mission } = boot("mission1", (s) => ({ ...s, players: s.players.map((p) => ({ ...p, ai: undefined })) }));
  assert.deepEqual(mission.objectives.map((o) => o.id), ["deploy", "terminal"], "later steps are hidden until their turn");
  const camp = sim.entities.find((e) => e.type === "mobile_camp");
  sim.issue({ type: "deploy", id: camp.id });
  const seen = [];
  for (let t = 0; t < 40; t++) { sim.step(); seen.push(...sim.events.filter((e) => e.type === "objective").map((e) => e.id)); }
  assert.deepEqual(seen, ["deploy"]);
  assert.deepEqual(mission.objectives.map((o) => [o.id, o.done]), [["deploy", true], ["power", false], ["terminal", false]]);
  assert.ok(mission.check({ owns: { role: "hq" } }));
  assert.ok(!mission.check({ destroyed: { type: "export_terminal", owner: 1 } }));
  assert.ok(mission.check({ any: [{ after: 0 }, { earned: 1e9 }] }) && !mission.check({ all: [{ after: 0 }, { earned: 1e9 }] }));
});

test("cold open: the autopilot fights the prologue on its own, and stops the moment the player takes command", () => {
  const { sim, mission } = boot("prologue");
  const commander = sim.entities.find((e) => e.tag === "commander");
  assert.equal(commander?.type, "war_rig", "the commander's war rig is tagged for the marker");
  runUntil(sim, mission, 20);
  assert.ok(sim.entities.some((e) => e.owner === 0 && e.order?.type === "attackmove"), "the autopilot sent the army in");
  sim.issue({ type: "autopilot", owner: 0, on: false });
  sim.step();
  assert.equal(sim.players[0].autopilot, false);
  // From here on the AI issues nothing for the player's side (its own orders still play out); the only orders for it
  // are the mission's, sending its fresh reinforcements on assault.
  const before = new Set(sim.entities.map((e) => e.id));
  const issued = [];
  const issue = sim.issue;
  sim.issue = (cmd) => { issued.push(cmd); return issue(cmd); };
  runUntil(sim, mission, 30);
  const mine = (c) => c.owner === 0 || [c.id, ...(c.ids || [])].some((id) => sim.entities.find((e) => e.id === id)?.owner === 0);
  // (and the assault's own replanning for them)
  const fresh = (c) => c.ids?.length && c.ids.every((id) => !before.has(id));
  assert.equal(issued.filter((c) => mine(c) && !fresh(c)).length, 0, "no new orders for the player's own units");
  assert.ok(issued.some((c) => c.type === "assault" && fresh(c)), "reinforcements arrived and went on assault");
  assert.ok(issued.length > 0, "the Compact's AI still plays");
});

test("cold open as a demo: left alone, the autopilot wins the prologue within five minutes", () => {
  const { sim, mission } = boot("prologue");
  runUntil(sim, mission, 300);
  assert.equal(mission.result?.won, true, "the Compact Tower fell");
  assert.ok(!sim.entities.some((e) => e.type === "compact_hq"));
});

test("prologue: no base to build, and reinforcements alone win it soon after the player takes command", () => {
  const { sim, mission, sc } = boot("prologue");
  assert.equal(sc.build, false);
  runUntil(sim, mission, 3);
  sim.issue({ type: "autopilot", owner: 0, on: false });
  const t0 = sim.tick;
  runUntil(sim, mission, 300); // the player does nothing at all
  assert.equal(mission.result?.won, true, "the Compact's HQ fell");
  assert.ok((sim.tick - t0) / TICK_HZ < 240, `won in ${((sim.tick - t0) / TICK_HZ).toFixed(0)} s`);
});

/** The scripted commander for Mission 1: the AI builds the base; from 5:30, every 30 s, idle fighters hit the terminal. */
function scriptedMission1() {
  const { sim, mission } = boot("mission1");
  sim.addController(createAI(sim, 0, { buildOrder: ["power", "refinery", "barracks", "factory", "power", "defence", "refinery", "power", "defence"], waves: [] }).tick);
  sim.addController((s) => {
    if (s.tick < 20 * 330 || s.tick % (20 * 30)) return;
    const term = s.entities.find((e) => e.type === "export_terminal" && e.owner === 1);
    const ids = s.entities.filter((e) => e.owner === 0 && e.kind !== "building" && e.weapon && !e.job).map((e) => e.id);
    if (term && ids.length >= 8) s.issue({ type: "attack", ids, target: term.id });
  });
  return { sim, mission };
}

test("acceptance replay: a scripted full win of Mission 1 inside 20 minutes, the same every time", () => {
  const a = scriptedMission1();
  runUntil(a.sim, a.mission, 20 * 60);
  assert.equal(a.mission.result?.won, true, "Mission 1 won");
  assert.ok(a.mission.objectives.every((o) => o.done), "every objective done");
  const mins = a.sim.tick / TICK_HZ / 60;
  assert.ok(mins >= 5 && mins <= 20, `won in ${mins.toFixed(1)} min`);
  const b = scriptedMission1();
  runUntil(b.sim, b.mission, 20 * 60);
  assert.equal(b.sim.tick, a.sim.tick);
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

test("Mission 1 is lost when the countdown to Core Zero's node runs out", () => {
  const { sim, mission } = boot("mission1", (s) => ({ ...s, mission: { ...s.mission, countdown: { ...s.mission.countdown, seconds: 30 } } }));
  assert.equal(mission.countdown.label, "Core Zero node");
  runUntil(sim, mission, 40);
  assert.equal(mission.result?.won, false);
  assert.match(mission.result.reason, /node is awake/);
  assert.ok(sim.result && sim.result.losers.includes(0));
});

test("the ending: the Core comes online, locks every build queue, destroys the rivals first, then everything, then static", () => {
  // The ending's own clock is 25 minutes (or the fall of the Deep Seam's four headquarters); here it runs in 60 s, and
  // the Deep Seam's raids are off so the Core is still standing when it wakes.
  const { sim, mission } = boot("ending", (sc) => { sc.mission.countdown.seconds = 60; sc.mission.reinforcements = []; sc.players[1].ai.waves = []; return sc; });
  const order = [];
  let online = -1, staticAt = -1;
  for (let t = 0; t < 400 * TICK_HZ && !mission.result; t++) {
    sim.step();
    for (const ev of sim.events) {
      if (ev.type === "core-online") online = sim.tick;
      if (ev.type === "static") staticAt = sim.tick;
      if (ev.type === "death" && ev.by === CORE_OWNER) order.push(ev.owner);
    }
    if (online > 0 && order.length === 0) {
      assert.ok(Object.values(sim.players).filter((P) => P.id !== CORE_OWNER).every((P) => P.locked), "every queue is locked");
      sim.issue({ type: "build", owner: 0, item: "security_crew" });
      sim.step();
      assert.ok(Object.values(sim.players[0].queues).every((q) => q === null), "the build queue takes no orders");
    }
  }
  assert.ok(online >= 60 * TICK_HZ, "the Core comes online when its countdown ends");
  assert.ok(staticAt > online, "then the map goes to static");
  assert.equal(mission.result?.ending, true);
  assert.equal(sim.entities.length, 0, "nothing is left");
  const firstMine = order.indexOf(0);
  assert.ok(firstMine > 0 && order.slice(0, firstMine).every((o) => o === 1), "the rival faction goes first");
  assert.ok(order.slice(firstMine).every((o) => o === 0), "then your base");
});

/** The Deep Seam's Mission 1, played by a script: an economy AI on the player's side, a drill tank every 30 s, and
 *  from minute six everything with a gun sent at the Collective's Ore Processor every 40 s. */
function playDeepSeam1() {
  const a = boot("ds-mission1");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["barracks", "factory", "refinery", "power", "factory", "defence", "power"], waves: [] }).tick);
  a.sim.addController((s) => { if (s.tick % (30 * TICK_HZ) === 0 && s.tick > 120 * TICK_HZ) s.issue({ type: "build", owner: 0, item: "drill_tank", n: 1 }); });
  a.sim.addController((s) => {
    if (s.tick <= 360 * TICK_HZ || s.tick % (40 * TICK_HZ)) return;
    const t = s.entities.find((e) => e.owner === 1 && e.type === "ore_processor");
    if (t) s.issue({ type: "attack", ids: s.entities.filter((e) => e.owner === 0 && e.weapon && e.kind !== "building").map((e) => e.id), target: t.id });
  });
  runUntil(a.sim, a.mission, 25 * 60);
  return a;
}
test("Deep Seam Mission 1: a scripted win (instalment paid, Ore Processor destroyed) inside the lease, the same every time", () => {
  const a = playDeepSeam1();
  assert.equal(a.mission.result?.won, true, "won");
  assert.ok(a.mission.objectives.every((o) => o.done), "every objective done");
  assert.equal(a.sc.players[0].faction, "deepseam");
  const b = playDeepSeam1();
  assert.equal(b.sim.tick, a.sim.tick);
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 3, Portland: a water invasion ------------------------------------------------------------------------------

test("Portland, Hold the Bay: landings come from the sea and unload; sink the Lease Vessel and hold till dawn to win", () => {
  const { sim, mission } = boot("portland");
  sim.addController(createAI(sim, 0, { buildOrder: ["defence", "defence", "seadef"], waves: [] }).tick); // a defender
  const seen = [];
  let vessel = null;
  for (let t = 0; t < 905 * TICK_HZ && !mission.result; t++) {
    sim.step();
    for (const e of sim.events) if (["landing", "unload"].includes(e.type)) seen.push(e);
    vessel ||= sim.entities.find((e) => e.type === "lease_vessel");
    if (t === 400 * TICK_HZ && vessel?.hp > 0) sim.damage(vessel, vessel.hp + 1, { owner: 0, kind: "rocket", from: 0 }); // rocket crews got it
  }
  assert.ok(seen.filter((e) => e.type === "landing").length >= 7, "the waves came");
  assert.ok(seen.filter((e) => e.type === "unload").length >= 5, "barges beached and unloaded");
  assert.ok(vessel, "the Lease Vessel sailed in");
  assert.equal(mission.result?.won, true, mission.result?.reason);
});

test("Portland, Brownout: the Deep Seam lands from the sea and blacks out the data centres; losing everyone loses", () => {
  const { sim, mission } = boot("ds-portland");
  const G = sim.grid, mine = () => sim.entities.filter((e) => e.owner === 0 && e.kind !== "building");
  const [bx, by] = [G.ox + 79, G.oy + 64];
  sim.issue({ type: "move", ids: mine().filter((e) => e.type === "bilge_barge").map((e) => e.id), x: bx, y: by });
  sim.issue({ type: "move", ids: mine().filter((e) => e.type === "lease_vessel").map((e) => e.id), x: G.ox + 80, y: G.oy + 71 });
  sim.issue({ type: "attackmove", ids: mine().filter((e) => !["bilge_barge", "lease_vessel"].includes(e.type)).map((e) => e.id), x: bx, y: by });
  for (let t = 0; t < 1200 * TICK_HZ && !mission.result; t++) {
    sim.step();
    if (t % 40 === 0) { const ld = mine().filter((e) => e.cargo?.length && !e.moving); if (ld.length) sim.issue({ type: "unload", ids: ld.map((e) => e.id) }); }
    if (t % 600 === 300) {
      sim.issue({ type: "assault", ids: mine().filter((e) => e.type !== "lease_vessel").map((e) => e.id) });
      const idle = mine().filter((e) => e.type === "bilge_barge" && e.cargo?.length && !e.moving);
      if (idle.length) sim.issue({ type: "move", ids: idle.map((e) => e.id), x: bx, y: by });
    }
  }
  assert.equal(mission.result?.won, true, mission.result?.reason);

  const b = boot("ds-portland");
  for (const e of [...b.sim.entities]) if (e.owner === 0) b.sim.damage(e, e.hp + 1, { owner: 1, kind: "shell", from: 0 });
  for (let t = 0; t < 40 && !b.mission.result; t++) b.sim.step();
  assert.equal(b.mission.result?.won, false, "nobody left ashore or afloat: lost");
});

test("the Humanoid: trained by the player, it joins the allied robot player, founds its base, and that base builds itself", () => {
  const { sim, mission } = boot("ending", (sc) => { sc.mission.reinforcements = []; sc.players[1].ai.waves = []; return sc; });
  assert.equal(sim.options(0).find((o) => o.item === "humanoid").status, "available", "the AI Core unlocks it");
  sim.issue({ type: "build", owner: 0, item: "humanoid", n: 2 });
  let founded = 0, joined = 0;
  for (let t = 0; t < 150 * TICK_HZ; t++) { sim.step(); for (const ev of sim.events) if (ev.type === "robot") { joined++; if (ev.founded) founded++; } }
  assert.equal(joined, 2, "both walked off to the ally");
  assert.equal(founded, 1, "the first founded the base");
  const ally = sim.entities.filter((e) => e.owner === 2);
  assert.equal(ally.filter((e) => e.type === "humanoid").length, 2);
  assert.ok(ally.filter((e) => e.kind === "building").length >= 4, `the robots built a base (${ally.filter((e) => e.kind === "building").map((e) => e.type)})`);
  assert.ok(mission.objectives.find((o) => o.id === "robots").done);
  // Elsewhere the Humanoid is locked: no AI Core, no robots.
  const m1 = boot("mission1");
  assert.equal(m1.sim.options(0).find((o) => o.item === "humanoid").status, "locked");
});
