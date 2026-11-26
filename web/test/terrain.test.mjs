// The browser's fallback terrain tables (web/js/terrain.js) must match what the pipeline writes into world.json, and
// the cover enum must match the table: the art picks stamps by these ids.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_TABLES, COVER, ARID_COVERS, resolveTables } from "../js/terrain.js";

const world = JSON.parse(readFileSync(new URL("../data/world.json", import.meta.url), "utf8"));

test("default cover table matches the built world.json (ids, keys, colours)", () => {
  const built = world.tables.cover.map(({ id, key, color }) => ({ id, key, color }));
  const fallback = DEFAULT_TABLES.cover.map(({ id, key, color }) => ({ id, key, color }));
  assert.deepEqual(fallback, built);
});

test("COVER enum names every cover id once", () => {
  const ids = Object.values(COVER).sort((a, b) => a - b);
  assert.deepEqual(ids, DEFAULT_TABLES.cover.map((t) => t.id));
  for (const id of ARID_COVERS) assert.ok(ids.includes(id));
});

test("resolveTables fills gaps from the defaults", () => {
  const t = resolveTables({ cover: [{ id: 4, name: "Hummock grass" }] });
  assert.equal(t.cover.find((c) => c.id === 4).name, "Hummock grass");
  assert.equal(t.cover.find((c) => c.id === 4).color, DEFAULT_TABLES.cover.find((c) => c.id === 4).color);
  assert.equal(t.cover.length, DEFAULT_TABLES.cover.length);
});

test("world.json is version 3 with an Australian projection", () => {
  assert.equal(world.version, 3);
  assert.deepEqual(world.projection.albers, { lat1: -18, lat2: -36, lat0: 0, lon0: 132 });
  assert.equal(world.owner.length, world.grid.cols * world.grid.rows);
});
