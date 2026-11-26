import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission } from "../js/game/mission.js";
import { replaySteps } from "../js/game/replay.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json"), techtree = load("techtree.json");

/** A battle as the battle mode builds it: AI and mission controllers, and a logging issue (the player's orders only). */
function boot(id) {
  const sc = load(`scenarios/${id}.json`);
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && (!p.human || p.autopilot)) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = sc.mission ? createMission(sim, sc.mission, { me: 0 }) : null;
  if (mission) sim.addController(mission.tick);
  const raw = sim.issue.bind(sim), log = [];
  let stepping = false;
  sim.issue = (cmd) => { const c = raw(cmd); if (!stepping) log.push({ at: sim.tick, cmd: structuredClone(cmd) }); return c; };
  const step = () => { stepping = true; sim.step(); stepping = false; };
  return { sim, raw, log, step, mission };
}

test("save and load: replaying the player's orders rebuilds the same game, which then plays on identically", () => {
  const a = boot("mission1");
  // A player: deploy, build, harvest, fight, the orders spread over five minutes.
  for (let t = 0; t < 300 * TICK_HZ; t++) {
    const s = a.sim;
    if (t === 20) s.issue({ type: "deploy", id: s.entities.find((e) => e.type === "mobile_camp").id });
    if (t === 200) s.issue({ type: "build", owner: 0, item: "solar_farm", n: 1 });
    if (t % 400 === 300) {
      const army = s.entities.filter((e) => e.owner === 0 && e.weapon && e.kind !== "building").map((e) => e.id);
      const foe = s.entities.find((e) => e.owner === 1 && e.kind !== "building");
      if (army.length && foe) s.issue({ type: "attack", ids: army, target: foe.id });
    }
    if (t === 2500) s.issue({ type: "assault", ids: s.entities.filter((e) => e.owner === 0 && e.weapon).map((e) => e.id), owner: 0 });
    a.step();
  }
  assert.ok(a.log.length >= 4, `orders were logged (${a.log.length})`);
  const save = { tick: a.sim.tick, log: structuredClone(a.log), hash: a.sim.hash() };
  // Load it into a fresh battle.
  const b = boot("mission1");
  let n = 0;
  for (const done of replaySteps(b.sim, b.raw, save.log, save.tick, () => n++)) assert.ok(done >= 0 && done <= 1);
  assert.equal(n, save.log.length, "every order replayed");
  assert.equal(b.sim.tick, save.tick);
  assert.equal(b.sim.hash(), save.hash, "the restored game matches the saved one");
  // And both play on identically.
  for (let t = 0; t < 60 * TICK_HZ; t++) { a.step(); b.step(); }
  assert.equal(b.sim.hash(), a.sim.hash(), "still identical a minute later");
});
