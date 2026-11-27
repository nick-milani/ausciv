// No two levels played back to back share a song (Nick: "no 2 back to back levels have the same song"). Takes and
// versions of one piece count as the same song: iron-march and iron-march-2, vault-chase-take1 and -violas-take2.
// Spare for the next level: neon-foundry-2 (made with tools/music.mjs, Lyria; loop points by tools/loops.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const scenario = (id) => JSON.parse(readFileSync(new URL(`../data/scenarios/${id}.json`, import.meta.url), "utf8"));
const song = (id) => scenario(id).music?.src;
/** The piece a file belongs to: its first two words (iron-march-2.mp3 → iron-march). */
const piece = (src) => src.split("/").pop().replace(/\.\w+$/, "").split("-").slice(0, 2).join("-");

// Each pair: a level and one that can come straight after it (campaign/index.js: mission-end and the campaign map).
const NEXT = [
  ["prologue", "mission1"], // the Collective
  ["prologue", "ds-mission1"], // the Deep Seam
  ["mission1", "ending"],
  ["mission1", "portland"],
  ["ds-mission1", "ds-portland"],
];

test("every campaign level has its own song", () => {
  for (const id of new Set(NEXT.flat())) assert.ok(song(id), `${id} has no music`);
});

test("no two back-to-back levels play the same song", () => {
  for (const [a, b] of NEXT) assert.notEqual(piece(song(a)), piece(song(b)), `${a} and ${b} both play ${piece(song(a))}`);
});
