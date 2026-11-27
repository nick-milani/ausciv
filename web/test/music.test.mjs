// No two levels played back to back share a song (Nick: "no 2 back to back levels have the same song"). Takes and
// versions of one piece count as the same song: iron-march and iron-march-2, vault-chase-take1 and -violas-take2.
// The order comes from web/data/campaigns.json (each side's missions, then its ending) after the prologue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const json = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const song = (id) => json(`scenarios/${id}.json`).music?.src;
/** The piece a file belongs to: its first two words (iron-march-2.mp3 → iron-march, riptide.mp3 → riptide). */
const piece = (src) => src.split("/").pop().replace(/\.\w+$/, "").split("-").slice(0, 2).join("-");

const C = json("campaigns.json");
const order = (side) => ["prologue", ...C[side].missions.map((m) => m.id).filter(Boolean), ...(C[side].ending ? [C[side].ending] : [])];

for (const side of ["collective", "deepseam"]) {
  test(`${side}: every built level has a song`, () => {
    for (const id of order(side)) assert.ok(song(id), `${id} has no music`);
  });
  test(`${side}: no two back-to-back levels play the same song`, () => {
    const ids = order(side);
    for (let i = 1; i < ids.length; i++) {
      const a = ids.at(i - 1), b = ids.at(i);
      assert.notEqual(piece(song(a)), piece(song(b)), `${a} and ${b} both play ${piece(song(a))}`);
    }
  });
}
