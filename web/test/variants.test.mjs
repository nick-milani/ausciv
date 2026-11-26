import { test } from "node:test";
import assert from "node:assert/strict";
import { withSide } from "../js/game/variants.js";

test("withSide: _bad variants replace their key on the bad side only, and never leak", () => {
  const sc = { mission: { winText: "Good win", winText_bad: "Bad win", objectives: [{ text: "a", text_bad: "b" }] },
    cutscenes: { ending: { lines: ["g"] }, ending_bad: { lines: ["b"] } }, keep: 3 };
  const g = withSide(sc, "good"), b = withSide(sc, "bad"), none = withSide(sc, undefined);
  assert.equal(g.mission.winText, "Good win");
  assert.equal(b.mission.winText, "Bad win");
  assert.equal(b.mission.objectives[0].text, "b");
  assert.deepEqual(b.cutscenes.ending.lines, ["b"]);
  assert.deepEqual(none, g);
  assert.equal(JSON.stringify(b).includes("_bad"), false);
  assert.equal(JSON.stringify(g).includes("_bad"), false);
  assert.equal(b.keep, 3);
  assert.equal(sc.mission.winText, "Good win"); // the input is untouched
});
