// Smoke test for the Node test runner: web/js/hex.js against the golden cases shared with pipeline/core/hexgrid.py
// (tests/fixtures/hex_cases.json, regenerated only on purpose by tests/make_hex_fixture.py).
//   node --test web/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeGrid, hash01 } from "../js/hex.js";

const cases = JSON.parse(readFileSync(new URL("../../tests/fixtures/hex_cases.json", import.meta.url), "utf8"));
const grid = makeGrid(cases.grid);

test("cellAt matches the Python grid", () => {
  for (const c of cases.cell_at) assert.equal(grid.cellAt(c.x, c.y), c.cell, `${c.kind} (${c.x}, ${c.y})`);
});

test("cell centres match the Python grid", () => {
  for (const c of cases.center) {
    assert.ok(Math.abs(grid.cx(c.cell) - c.x) < 1e-9, `cx(${c.cell})`);
    assert.ok(Math.abs(grid.cy(c.cell) - c.y) < 1e-9, `cy(${c.cell})`);
  }
});

test("neighbours match the Python grid, in direction order", () => {
  for (const c of cases.neighbours) {
    const got = [0, 1, 2, 3, 4, 5].map((d) => grid.neighbour(c.cell, d)).filter((n) => n >= 0);
    assert.deepEqual(got, c.neighbours, `cell ${c.cell}`);
  }
});

test("hash01 is deterministic and in [0, 1)", () => {
  for (let i = 0; i < 1000; i++) {
    const v = hash01(i, 7);
    assert.equal(v, hash01(i, 7));
    assert.ok(v >= 0 && v < 1);
  }
});
