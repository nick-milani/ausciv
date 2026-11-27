// Core Zero's retainer: the Deep Seam's commander ships raw ore at 1x and is paid a 2x retainer on top of every load,
// so a Deep Seam mission is as rich per trip as a Collective one; mission goals still count only the ore's own value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json"), techtree = load("techtree.json");

test("retainer: a Deep Seam commander's terminal pays 3x in credits, 1x in earned; AI and the Compact get none", () => {
  const sc = structuredClone(load("scenarios/ds-mission1.json"));
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  const P = sim.players[0], c0 = P.credits;
  assert.equal(P.retainer, techtree.economy.retainer);
  for (const p of sc.players.filter((q) => !q.human)) assert.equal(sim.players[p.id].retainer, 0);
  for (let t = 0; t < 150 * TICK_HZ && P.earned < 400; t++) sim.step();
  assert.ok(P.earned >= 200, `shipped some ore (${P.earned})`);
  // Nothing was bought, so every credit gained came from shipments.
  assert.ok(Math.abs(P.credits - c0 - P.earned * (1 + techtree.economy.retainer)) < 1, `${P.credits - c0} vs ${P.earned}`);
});
