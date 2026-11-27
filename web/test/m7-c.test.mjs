// M7, the Deep Seam's Missions 4, 6 and 7: Company Town (Mount Isa: no base, capture the town with lobbyists),
// Cable Cut (north-west Tasmania: a commando raid on the cable stations and the hydro) and Water Rights (the
// Riverland: an established base racing a lease countdown under raids). Each is played through by a script and
// replays to the same state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSim, TICK_HZ } from "../js/game/sim.js";
import { createAI } from "../js/game/ai.js";
import { createMission } from "../js/game/mission.js";

const load = (p) => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url), "utf8"));
const units = load("units.json");
const techtree = load("techtree.json");

function boot(id) {
  const sc = structuredClone(load(`scenarios/${id}.json`));
  const sim = createSim({ map: load(`tactical/${sc.map}.json`), unitTypes: units, scenario: sc, seed: sc.seed, techtree });
  for (const p of sc.players) if (p.ai && !p.human) sim.addController(createAI(sim, p.id, p.ai).tick);
  const mission = createMission(sim, sc.mission, { me: 0 });
  sim.addController(mission.tick);
  return { sim, mission, sc };
}
const WATCH = new Set(["joined", "reinforcements", "landing", "captured"]);
/** Run until the mission ends (or `secs`); returns the joins, reinforcements, landings and captures on the way. */
const runUntil = (sim, mission, secs) => {
  const seen = [];
  for (let t = 0; t < secs * TICK_HZ && !mission.result; t++) { sim.step(); for (const e of sim.events) if (WATCH.has(e.type)) seen.push({ ...e, at: sim.tick / TICK_HZ }); }
  return seen;
};
const status = (a) => `objectives: ${a.mission.objectives.map((o) => `${o.id}:${o.done}`).join(" ")}; tick ${a.sim.tick}; ${a.mission.result?.reason || ""}`;
const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const nearest = (list, p) => list.reduce((b, e) => (!b || d2(e, p) < d2(b, p) ? e : b), null);
const mine = (s) => s.entities.filter((e) => e.owner === 0 && e.kind !== "building");
const fighters = (s) => mine(s).filter((e) => e.weapon && !e.job);
const threats = (s) => s.entities.filter((e) => e.owner === 1 && e.weapon); // armed units and towers

/** A raid script: for each target in turn (a building test to capture, or {kill: test} to destroy), clear what shoots
 *  near it or at the army, then walk a lobbyist in or knock it down. Optionally pick up a stranded squad first. */
function captureScript(sim, { targets, rally, pickup, every = 2, until = () => false, standoff = 9 }) {
  let picked = !pickup;
  sim.addController((s) => {
    if (s.tick % (every * TICK_HZ) || until()) return;
    const G = s.grid;
    if (!picked) {
      picked = mine(s).some((e) => e.group === pickup.group);
      if (!picked) {
        const ids = fighters(s).filter((e) => !e.moving && !e.target).map((e) => e.id);
        if (ids.length) s.issue({ type: "attackmove", ids, x: G.ox + pickup.at[0], y: G.oy + pickup.at[1] });
        return;
      }
    }
    let T = null, cap = true;
    for (const f of targets) { T = s.entities.find((e) => e.owner === 1 && (f.kill || f)(e)); if (T) { cap = !f.kill; break; } }
    if (!T) return;
    const fs = fighters(s);
    const near = threats(s).filter((e) => d2(e, T) < 8 * 8);
    const c = fs.length ? { x: fs.reduce((a, e) => a + e.x, 0) / fs.length, y: fs.reduce((a, e) => a + e.y, 0) / fs.length } : T;
    const close = threats(s).filter((e) => d2(e, c) < 7 * 7); // whatever is shooting at the army comes first
    if (close.length || near.length) {
      const t = nearest(close.length ? close : near, close.length ? c : T);
      const ids = fs.filter((e) => e.order?.type !== "attack" || e.order.target !== t.id).map((e) => e.id);
      if (ids.length) s.issue({ type: "attack", ids, target: t.id });
    } else if (!cap) {
      const ids = fs.filter((e) => e.order?.type !== "attack" || e.order.target !== T.id).map((e) => e.id);
      if (ids.length) s.issue({ type: "attack", ids, target: T.id });
    } else {
      // Nothing shooting: stand off out of sight of what we mean to buy (idle guns fire at any building they see).
      const k = Math.sqrt(d2(c, T)) || 1, R = standoff;
      const [sx, sy] = [T.x + ((c.x - T.x) / k) * R, T.y + ((c.y - T.y) / k) * R];
      const ids = fs.filter((e) => !e.moving && (e.target || Math.abs(Math.sqrt(d2(e, T)) - R) > 3)).map((e) => e.id);
      if (ids.length) s.issue({ type: "move", ids, x: sx, y: sy });
    }
    const lob = mine(s).filter((e) => e.capture);
    if (cap && !near.length && !lob.some((e) => e.order?.type === "capture" && e.order.target === T.id)) {
      const l = nearest(lob.filter((e) => e.order?.type !== "capture"), T);
      if (l) s.issue({ type: "capture", ids: [l.id], target: T.id });
    }
    // Idle lobbyists trail the army.
    const idle = lob.filter((e) => !e.order && !e.moving && d2(e, T) > 12 * 12).map((e) => e.id);
    if (idle.length && rally && cap) s.issue({ type: "move", ids: idle, x: T.x - 6, y: T.y + 4 });
  });
}

// --- Mission 4: Company Town ------------------------------------------------------------------------------------------

function playCompanyTown() {
  const a = boot("ds-company-town");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["barracks"], waves: [],
    army: { infantry: ["private_security", "lobbyist", "private_security"], vehicles: [], beasts: [] } }).tick);
  const is = (type) => (e) => e.type === type;
  const camps = () => a.mission.objectives.find((o) => o.id === "camps")?.done;
  captureScript(a.sim, { rally: true, pickup: { group: "compact", at: [34, 29] },
    targets: [is("compact_hq"), is("workers_camp"), is("site_office")], until: () => camps() });
  // Once the camps are signed up and the bailiffs are in, everyone goes on assault (the Attack command).
  a.sim.addController((s) => { if (s.tick % (30 * TICK_HZ) === 0 && camps()) s.issue({ type: "assault", ids: fighters(s).map((e) => e.id) }); });
  a.seen = runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("Deep Seam 4, 6, 7: scenarios load cleanly (buildings on land, no overlaps), the Foreman briefs, the outro ends on the rent review", () => {
  const next = { "ds-company-town": "the power", "ds-cable-cut": "the rivers", "ds-water-rights": "the coast" };
  for (const id of Object.keys(next)) {
    const { sim, sc } = boot(id);
    const blds = sim.entities.filter((e) => e.kind === "building");
    assert.equal(blds.length, sc.buildings.length, `${id}: every building spawned`);
    const cells = blds.flatMap((b) => b.cells);
    assert.equal(new Set(cells).size, cells.length, `${id}: no overlapping footprints`);
    const map = load(`tactical/${sc.map}.json`), cost = Object.fromEntries(map.tables.ground.map((g) => [g.id, g.cost]));
    for (const bl of blds) assert.ok(bl.cells.every((k) => cost[map.ground[k]] > 0), `${id}: ${bl.type} on land`);
    assert.equal(sc.players[0].faction, "deepseam");
    assert.equal(sc.briefing.portrait, "foreman");
    assert.ok(sc.cutscenes.outro.shots.some((s) => s.line.includes(`New rent: ${next[id]}.`)), `${id}: rent review`);
  }
  assert.equal(boot("ds-company-town").sim.entities.filter((e) => e.owner === 0 && e.kind === "building").length, 0, "Company Town: no base");
  assert.equal(boot("ds-cable-cut").sim.entities.filter((e) => e.owner === 0 && e.kind === "building").length, 0, "Cable Cut: no base");
});

test("losing: Company Town with no lobbyists and no office; Cable Cut with the strike team gone", () => {
  for (const [id, kill] of [["ds-company-town", (e) => e.type === "lobbyist"], ["ds-cable-cut", () => true]]) {
    const b = boot(id);
    for (const e of [...b.sim.entities]) if (e.owner === 0 && kill(e)) b.sim.damage(e, e.hp + 1, { owner: 1, kind: "shell", from: 0 });
    runUntil(b.sim, b.mission, 3);
    assert.equal(b.mission.result?.won, false, `${id}: lost`);
  }
});

test("Company Town (Mount Isa, desert): no base; lobbyists buy the company office and the camps, the Compact crews join, the bailiffs wreck the depot", () => {
  const a = playCompanyTown();
  assert.equal(a.sim.grid.theatre, "desert");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  assert.ok(a.seen.some((e) => e.type === "joined" && e.group === "compact" && e.owner === 0), "the Compact crews down the mine joined");
  assert.ok(a.seen.some((e) => e.type === "captured" && e.item === "compact_hq" && e.owner === 0), "a lobbyist bought the company office");
  assert.ok(a.seen.some((e) => e.type === "reinforcements" && e.owner === 0), "the bailiffs came");
  const b = playCompanyTown();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 6: Cable Cut ---------------------------------------------------------------------------------------------

function playCableCut() {
  const a = boot("ds-cable-cut");
  const done = (id) => a.mission.objectives.find((o) => o.id === id)?.done;
  const is = (type, x0) => (e) => e.type === type && (x0 == null || (x0 < 0 ? e.x - a.sim.grid.ox < -x0 : e.x - a.sim.grid.ox > x0));
  captureScript(a.sim, { rally: true, targets: [
    { kill: is("turret", -60) }, { kill: is("data_centre", -60) }, // the west station
    (e) => e.type === "solar_farm" && !done("hydro"),                // the hydro, at the dam
    { kill: is("turret", 70) }, { kill: is("data_centre", 70) },     // the east station
  ] });
  a.seen = runUntil(a.sim, a.mission, 30 * 60);
  return a;
}
test("Cable Cut (north-west Tasmania, forest): a commando raid; both cable stations down, the hydro seized, the barge arrives", () => {
  const a = playCableCut();
  assert.equal(a.sim.grid.theatre, "forest");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  assert.ok(a.mission.objectives.find((o) => o.id === "first").done, "the first cable cut");
  assert.ok(a.seen.some((e) => e.type === "reinforcements" && e.owner === 0), "the barge landed reinforcements");
  assert.ok(a.seen.some((e) => e.type === "captured" && e.item === "solar_farm" && e.owner === 0), "a lobbyist bought the hydro");
  const b = playCableCut();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});

// --- Mission 7: Water Rights ------------------------------------------------------------------------------------------

function playWaterRights() {
  const a = boot("ds-water-rights");
  a.sim.addController(createAI(a.sim, 0, { buildOrder: ["defence", "defence", "power", "defence"], waves: [],
    army: { infantry: ["private_security"], vehicles: ["drill_tank"], beasts: ["good_boy", "croc_dozer"] } }).tick);
  let bought = 0; // up to eight more trucks over the game, while fewer than five are out and the queue is free
  a.sim.addController((s) => { if (s.tick % (20 * TICK_HZ) || bought >= 8 || s.players[0].queues.vehicles || s.players[0].backlog.vehicles.length) return;
    if (s.entities.filter((e) => e.owner === 0 && e.type === "armoured_truck").length >= 5) return;
    s.issue({ type: "build", owner: 0, item: "armoured_truck", n: 1 }); bought++; });
  // Escort: whatever comes near a truck gets the army.
  a.sim.addController((s) => { if (s.tick % (5 * TICK_HZ)) return;
    const trucks = s.entities.filter((e) => e.owner === 0 && e.type === "armoured_truck");
    const raiders = s.entities.filter((e) => e.owner === 1 && e.kind !== "building" && trucks.some((t) => d2(t, e) < 9 * 9));
    if (!raiders.length) return;
    const fs = fighters(s), c = { x: fs.reduce((q, e) => q + e.x, 0) / (fs.length || 1), y: fs.reduce((q, e) => q + e.y, 0) / (fs.length || 1) };
    const r = nearest(raiders, c), ids = fs.filter((e) => !e.target).map((e) => e.id);
    if (ids.length) s.issue({ type: "attackmove", ids, x: r.x, y: r.y });
  });
  a.seen = runUntil(a.sim, a.mission, 19 * 60);
  return a;
}
test("Water Rights (the Riverland, coast): ship the allocation before the lease is due, under farmer-militia raids", () => {
  const a = playWaterRights();
  assert.equal(a.sim.grid.theatre, "coast");
  assert.equal(a.mission.result?.won, true, `won (${status(a)})`);
  assert.ok(a.sim.players[0].earned >= 12000);
  assert.ok(a.mission.countdown.left > 0, "inside the lease");
  assert.ok(a.seen.filter((e) => e.type === "landing" && e.owner === 1).length >= 4, "the militias raided");
  const b = playWaterRights();
  assert.equal(b.sim.hash(), a.sim.hash(), "the replay matches");
});
