// The battle simulation: pathfinding cases, a group move around water and rock on the real Pilbara battle map, and
// a deterministic replay (the M2 acceptance test, headless).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGrid } from "../js/game/grid.js";
import { findPath, smoothPath, lineOpen } from "../js/game/path.js";
import { createSim } from "../js/game/sim.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const map = load("tactical/pilbara.json");
const units = load("units.json");
const scenario = load("scenarios/m2-test.json");

/** A tiny map from ASCII rows: "." open, "#" blocked, "~" water, ":" rough (cost 2). */
function asciiGrid(rows) {
  const H = rows.length, W = rows[0].length;
  const code = { ".": 4, "#": 8, "~": 0, ":": 7 };
  return createGrid({
    id: "t", theatre: "test", origin: [0, 0], width: W, height: H, elev: new Array(W * H).fill(0),
    ground: rows.join("").split("").map((c) => code[c]),
    tables: { ground: [{ id: 0, cost: 0 }, { id: 4, cost: 1 }, { id: 7, cost: 2 }, { id: 8, cost: 0 }] },
  });
}

test("A* goes around a wall and never through blocked cells", () => {
  const g = asciiGrid([
    "..........",
    "....#.....",
    "....#.....",
    "....#.....",
    "....#.....",
    "..........",
  ]);
  const p = findPath(g, 1 * 10 + 1, 2 * 10 + 8);
  assert.ok(p, "path found");
  assert.equal(p[0], 11);
  assert.equal(p.at(-1), 28);
  for (const c of p) assert.ok(g.passable(c), `cell ${c} passable`);
  assert.ok(p.some((c) => c === 5 || c === 45 || c === 55 || c === 4 || c === 54), "goes round an end of the wall");
});

test("A* does not cut corners between two blocked cells", () => {
  const g = asciiGrid([
    "...",
    ".#.",
    "#..",
  ]);
  // From (0,1) to (1,2): the direct diagonal squeezes between (1,1) and (0,2), both blocked; it must go round the top.
  const p = findPath(g, 3, 7);
  assert.ok(p && p.length > 2, "a longer path round the top");
  assert.notDeepEqual(p, [3, 7]);
  assert.ok(p.includes(0) && p.includes(2), "via the top row");
});

test("A* prefers open ground over rough ground when it is cheaper", () => {
  const g = asciiGrid([
    ".........",
    ".:::::::.",
    ".:::::::.",
    ".........",
  ]);
  const p = findPath(g, 1 * 9 + 0, 2 * 9 + 8);
  const rough = p.filter((c) => g.costAt(c) > 1).length;
  assert.ok(rough <= 1, `crosses at most one rough cell, crossed ${rough}`);
});

test("unreachable targets return null; smoothing keeps lines open", () => {
  const g = asciiGrid([
    "...#...",
    "...#...",
    "...#...",
  ]);
  assert.equal(findPath(g, 0, 6), null);
  const open = asciiGrid(["........", "........"]);
  const s = smoothPath(open, findPath(open, 0, 15));
  assert.deepEqual(s, [0, 15]);
  assert.ok(lineOpen(open, 0, 15));
});

test("the Pilbara map: a ten-unit group crosses to the far side of the bay without touching water or rock", () => {
  const sim = createSim({ map, unitTypes: units, scenario, seed: scenario.seed });
  const ids = sim.entities.filter((e) => e.owner === 0).map((e) => e.id);
  assert.equal(ids.length, 10);
  const g = sim.grid;
  const target = [g.ox + 100.5, g.oy + 12.5];
  sim.issue({ type: "move", ids, x: target[0], y: target[1] });
  let bad = 0;
  for (let t = 0; t < 20 * 400; t++) {
    sim.step();
    for (const e of sim.entities) if (!g.passable(g.cellAt(e.x, e.y))) bad++;
    if (t > 20 && sim.entities.every((e) => !e.moving)) break;
  }
  assert.equal(bad, 0, "no unit ever stood on water or rock");
  for (const e of sim.entities.filter((e) => e.owner === 0)) {
    assert.ok(Math.hypot(e.x - target[0], e.y - target[1]) < 4, `unit ${e.id} arrived (${(e.x - target[0]).toFixed(1)}, ${(e.y - target[1]).toFixed(1)})`);
    assert.equal(e.moving, false);
  }
});

test("replay: the same scenario and command list reproduce the same end state", () => {
  const run = () => {
    const sim = createSim({ map, unitTypes: units, scenario, seed: scenario.seed });
    const g = sim.grid;
    const mine = sim.entities.filter((e) => e.owner === 0).map((e) => e.id);
    const script = [
      { tick: 1, type: "move", ids: mine, x: g.ox + 60.5, y: g.oy + 60.5 },
      { tick: 300, type: "move", ids: mine.slice(0, 4), x: g.ox + 90.5, y: g.oy + 40.5 },
      { tick: 420, type: "stop", ids: mine.slice(8) },
      { tick: 600, type: "move", ids: mine.slice(4), x: g.ox + 20.5, y: g.oy + 70.5 },
    ];
    for (const c of script) sim.issue(c);
    for (let t = 0; t < 2400; t++) sim.step();
    return { hash: sim.hash(), pos: sim.entities.map((e) => [e.id, +e.x.toFixed(3), +e.y.toFixed(3)]) };
  };
  const a = run(), b = run();
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.pos, b.pos);
});

test("fog: units reveal cells around them; explored stays after they leave", () => {
  const sim = createSim({ map, unitTypes: units, scenario, seed: 1 });
  const f = sim.fog[0];
  const e = sim.entities.find((x) => x.owner === 0);
  const here = sim.grid.cellAt(e.x, e.y);
  assert.equal(f.visible[here], 1);
  assert.equal(f.explored[here], 1);
  const far = sim.grid.cellAt(sim.grid.ox + 120.5, sim.grid.oy + 90.5);
  assert.equal(f.explored[far], 0, "the far corner starts in the shroud");
  sim.issue({ type: "move", ids: [e.id], x: sim.grid.ox + 30.5, y: sim.grid.oy + 40.5 });
  for (let t = 0; t < 20 * 120; t++) sim.step();
  assert.equal(f.explored[here], 1, "explored stays");
});
