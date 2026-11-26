import { test } from "node:test";
import assert from "node:assert/strict";
import { boxSelect, pickUnit, mergeSelection, createGroups } from "../js/game/select.js";

const E = [
  { id: 1, owner: 0, x: 1, y: 1, radius: 0.2 },
  { id: 2, owner: 0, x: 3, y: 1, radius: 0.4 },
  { id: 3, owner: 1, x: 2, y: 2, radius: 0.2 },
  { id: 4, owner: 0, x: 5, y: 5, radius: 0.2 },
];

test("box select takes only the owner's units, in any drag direction, counting their radius", () => {
  assert.deepEqual(boxSelect(E, 0, 0, 0, 2.7, 3), [1, 2]);
  assert.deepEqual(boxSelect(E, 0, 2.7, 3, 0, 0), [1, 2]);
  assert.deepEqual(boxSelect(E, 1, 0, 0, 10, 10), [3]);
  assert.deepEqual(boxSelect(E, 0, 6, 6, 7, 7), []);
});

test("click picks the nearest unit within reach", () => {
  assert.equal(pickUnit(E, 1.1, 1.0).id, 1);
  assert.equal(pickUnit(E, 3.5, 1.0).id, 2);
  assert.equal(pickUnit(E, 8, 8), null);
});

test("shift-click adds, or removes a unit already selected", () => {
  assert.deepEqual(mergeSelection([1], [2], false), [2]);
  assert.deepEqual(mergeSelection([1], [2], true), [1, 2]);
  assert.deepEqual(mergeSelection([1, 2], [2], true), [1]);
  assert.deepEqual(mergeSelection([1], [2, 4], true), [1, 2, 4]);
});

test("control groups remember ids and drop dead units", () => {
  const g = createGroups();
  g.set(1, [1, 2, 4]);
  assert.deepEqual(g.get(1), [1, 2, 4]);
  assert.deepEqual(g.get(1, new Set([1, 4])), [1, 4]);
  assert.deepEqual(g.get(2), []);
});
