// A link such as #battle=m4-test must survive until the extension that owns the key has loaded, however slow that is.
import test from "node:test";
import assert from "node:assert/strict";

function fakePage(hash) {
  const location = { pathname: "/", search: "", hash };
  const go = (_s, _t, url) => { const k = url.indexOf("#"); location.hash = k < 0 ? "" : url.slice(k); };
  Object.assign(globalThis, { location, history: { pushState: go, replaceState: go } });
  globalThis.window = Object.assign(globalThis.window || {}, { addEventListener() {} });
  return location;
}
const { createHashState } = await (fakePage(""), import("../js/app/api.js"));
const make = () => createHashState({ read: () => ({}), apply() {} });
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("the hash is not rewritten before the extensions are ready", async () => {
  const loc = fakePage("#battle=m4-test");
  const url = make();
  url.register("layers", { get: () => "hologram", set() {} });
  url.schedule();
  await tick(450); // longer than the debounce
  url.flush();
  assert.equal(loc.hash, "#battle=m4-test");
  let battle = null;
  url.register("battle", { get: () => battle, set: (v) => { battle = v; } });
  await tick(0);
  assert.equal(battle, "m4-test");
  url.ready();
  await tick(450);
  const p = new URLSearchParams(loc.hash.slice(1));
  assert.equal(p.get("battle"), "m4-test");
  assert.equal(p.get("layers"), "hologram");
});

test("once ready, the hash follows the app again", async () => {
  const loc = fakePage("");
  const url = make();
  url.register("layers", { get: () => "none", set() {} });
  url.ready();
  url.soon();
  await tick(10);
  assert.equal(loc.hash, "#layers=none");
});
