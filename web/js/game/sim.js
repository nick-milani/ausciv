// The battle simulation: a fixed 20 ticks a second, seeded random numbers, an entity list and a command queue. No DOM,
// no wall clock, no Math.random: a scenario plus a recorded command list replays to the same state, in the browser
// or in Node (web/test/*.test.mjs).
//
//   const sim = createSim({map, unitTypes, scenario, seed, techtree})
//   sim.issue(cmd)          queue a command for the next tick (returns it with its tick stamped)
//   sim.step()              advance one tick (DT seconds)
//   sim.entities            units and buildings, in id order ({kind: "infantry"|"vehicle"|"building", ...})
//   sim.players[id]         {credits, stock, exportRaw, power: {supply, demand, ratio, factor}, compute, queues, ...}
//   sim.ore                 {amount: Float32Array, kind: Uint8Array} per cell
//   sim.fog[owner]          {explored, visible} Uint8Array per cell
//   sim.canPlace(owner, item, cx, cy) → {ok, reason}; sim.options(owner) → build menu with each item's status
//   sim.hash()              a checksum of the state (for replay tests)
//
// Commands (all carry `tick` once issued):
//   {type: "move", ids, x, y}        a group moves to slots around the point at its slowest unit's speed
//   {type: "stop", ids}
//   {type: "harvest", ids, x, y}     haul crawlers mine the ore nearest the point, then keep harvesting
//   {type: "deploy", id}             a mobile camp unpacks into a Site Office where it stands
//   {type: "build", owner, item}     start a building, unit or (category "research") research item
//   {type: "cancel", owner, category}  cancel that queue and refund it
//   {type: "place", owner, item, cx, cy}  put a finished building down with its top-left cell at (cx, cy)
//   {type: "rally", id, x, y}        new units from this building gather there
//   {type: "export", owner, on}      export raw ore: haul crawlers are paid 1x at unload, instead of feeding the processors
//
// The economy is the spec's thesis: raw ore exported pays 1x at once; refined by an Ore Processor it pays 3x, but
// over time; with a powered Battery Fab, manufactured, 10x. Power supply versus demand scales every production
// rate (never below economy.low_power_floor) and switches turrets off when short.
import { createGrid } from "./grid.js";
import { findPath, smoothPath } from "./path.js";
import { mulberry32 } from "./rng.js";

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
const FOG_EVERY = 4; // ticks between visibility updates (5 a second)
const ARRIVE = 0.05; // km: close enough to a waypoint
export const ORE_KINDS = ["none", "iron", "lithium", "copper", "rare_earth"];
const CATEGORIES = ["buildings", "defences", "infantry", "vehicles", "research"];
const PRODUCER = { infantry: "workers_camp", vehicles: "machine_shop" };

const DEFAULT_TECH = {
  economy: {
    start_credits: 0, ore_value: 1, tiers: { raw: 1, refined: 3, manufactured: 10 }, truck_capacity: 200,
    harvest_per_second: 25, unload_per_second: 100, refine_per_second: 40, build_radius: 4, low_power_floor: 0.25,
  },
  buildings: {}, units: {}, research: {},
};

export function createSim({ map, unitTypes, scenario, seed = 1, techtree = null }) {
  const grid = map.passable ? map : createGrid(map);
  const rng = mulberry32(seed);
  const types = unitTypes.types || unitTypes;
  const tech = { ...DEFAULT_TECH, ...(techtree || {}) };
  const eco = { ...DEFAULT_TECH.economy, ...(tech.economy || {}) };
  const entities = [];
  let nextId = 1;
  let tick = 0;
  const queue = new Map(); // tick → [command]
  const owners = new Set();
  const baseCost = Float32Array.from(grid.cost); // the terrain's own cost, under any buildings
  const occupied = new Int32Array(grid.size); // building id per cell, 0 = none

  // --- players ---------------------------------------------------------------------------------------------------
  const players = {};
  const player = (id) => (players[id] ??= {
    id, credits: 0, stock: 0, exportRaw: false, compute: 0, researched: [], earned: 0,
    power: { supply: 0, demand: 0, ratio: 1, factor: 1 },
    queues: Object.fromEntries(CATEGORIES.map((c) => [c, null])), // {item, progress 0..1, ready, cost}
  });
  for (const p of scenario.players || []) {
    const P = player(p.id);
    P.credits = p.credits ?? eco.start_credits;
    owners.add(p.id);
  }

  // --- spawning ----------------------------------------------------------------------------------------------------
  function spawnUnit({ type, owner, x, y, dir = 0 }) {
    const t = types[type];
    if (!t) throw new Error(`unknown unit type "${type}"`);
    const e = {
      id: nextId++, type, owner, x, y, px: x, py: y, dir, kind: t.kind, speed: t.speed, radius: t.radius, sight: t.sight,
      path: null, wp: 0, groupSpeed: 0, moving: false, hp: 1,
    };
    if (type === "haul_crawler") e.job = { state: "seek", load: 0, cell: -1, wait: 0 };
    entities.push(e);
    owners.add(owner);
    player(owner);
    return e;
  }

  function spawnBuilding({ type, owner, cx, cy }) {
    const b = tech.buildings[type];
    const [w, h] = b.size;
    const cells = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) cells.push((cy + j) * grid.W + cx + i);
    const e = {
      id: nextId++, type, owner, kind: "building", cx, cy, w, h, cells,
      x: grid.ox + cx + w / 2, y: grid.oy + cy + h / 2, px: 0, py: 0, dir: 0,
      radius: Math.max(w, h) / 2, sight: 4 + Math.max(w, h) / 2, speed: 0, hp: 1, rally: null, powered: true,
    };
    e.px = e.x;
    e.py = e.y;
    for (const c of cells) {
      occupied[c] = e.id;
      grid.cost[c] = 0;
    }
    entities.push(e);
    owners.add(owner);
    player(owner);
    if (b.free_unit) {
      const [ex, ey] = exitPoint(e);
      spawnUnit({ type: b.free_unit, owner, x: ex, y: ey, dir: Math.PI / 2 });
    }
    return e;
  }

  /** Where units leave a building (and haul crawlers dock): the first open cell below its front, else nearby. */
  function exitPoint(b) {
    const mid = b.cx + Math.floor(b.w / 2);
    const front = (b.cy + b.h) * grid.W + mid;
    const c = b.cy + b.h < grid.H && grid.passable(front) ? front : grid.nearestPassable(front);
    return c >= 0 ? grid.center(c) : [b.x, b.y + b.h];
  }

  // Scenario units: positions in battle-grid cells (fractions allowed: [10.5, 20.5] is the centre of cell (10, 20)),
  // so a scenario survives re-cropping. `count` spreads a squad in rows of four, 0.9 km apart.
  for (const u of scenario.units || []) {
    const n = u.count || 1;
    for (let k = 0; k < n; k++) {
      const col = u.cell[0] + (n > 1 ? (k % 4) * 0.9 - 1.35 : 0), row = u.cell[1] + (n > 1 ? Math.floor(k / 4) * 0.9 : 0);
      let x = grid.ox + col, y = grid.oy + row;
      const c = grid.cellAt(x, y);
      if (!grid.passable(c)) {
        const free = grid.nearestPassable(c);
        if (free < 0) continue;
        [x, y] = grid.center(free);
      }
      spawnUnit({ type: u.type, owner: u.owner, x, y, dir: u.dir || 0 });
    }
  }
  for (const b of scenario.buildings || []) spawnBuilding({ type: b.type, owner: b.owner, cx: b.cell[0], cy: b.cell[1] });

  // Ore fields: each deposit fills the open cells within its radius, richest at the centre (seeded jitter).
  const ore = { amount: new Float32Array(grid.size), kind: new Uint8Array(grid.size) };
  for (const d of scenario.deposits || []) {
    const kind = Math.max(1, ORE_KINDS.indexOf(d.kind));
    const R = d.radius, [dc, dr] = d.cell;
    for (let j = Math.floor(dr - R); j <= Math.ceil(dr + R); j++) {
      for (let i = Math.floor(dc - R); i <= Math.ceil(dc + R); i++) {
        if (!grid.inBounds(i, j)) continue;
        const c = j * grid.W + i;
        const dist = Math.hypot(i + 0.5 - dc, j + 0.5 - dr);
        if (dist > R || !grid.passable(c)) continue;
        const amt = Math.round(d.richness * Math.sqrt(1 - dist / R) * (0.6 + 0.4 * rng()));
        if (amt > ore.amount[c]) { ore.amount[c] = amt; ore.kind[c] = kind; }
      }
    }
  }

  const fog = {};
  const fogFor = (owner) => (fog[owner] ??= { explored: new Uint8Array(grid.size), visible: new Uint8Array(grid.size) });
  for (const o of owners) fogFor(o);

  // --- tech --------------------------------------------------------------------------------------------------------
  const owned = (owner, type) => entities.some((e) => e.kind === "building" && e.owner === owner && e.type === type);
  const defOf = (item) => tech.buildings[item] ? { ...tech.buildings[item], kind: "building" }
    : tech.units[item] ? { ...tech.units[item], kind: "unit" }
      : tech.research[item] ? { ...tech.research[item], category: "research", kind: "research", prereq: ["rd_lab"] } : null;
  const prereqsMet = (owner, item) => (defOf(item)?.prereq || []).every((t) => owned(owner, t));

  /** The build menu for a player: every buildable item with {item, name, category, cost, status, reason, progress}. */
  function options(owner) {
    const P = player(owner);
    const out = [];
    const add = (item, def, category) => {
      const q = P.queues[category];
      let status = "available", reason = "";
      if (def.kind === "research" && P.researched.includes(item)) { status = "done"; reason = "Researched"; }
      else if (!prereqsMet(owner, item)) {
        status = "locked";
        reason = `Needs ${(def.prereq || []).filter((t) => !owned(owner, t)).map((t) => tech.buildings[t]?.name || t).join(", ")}`;
      } else if (q && q.item === item) status = q.ready ? "ready" : "building";
      else if (q) { status = "busy"; reason = "Queue busy"; }
      const cost = def.kind === "research" ? def.compute : def.cost;
      out.push({ item, name: def.name || types[item]?.name || item, category, cost, currency: def.kind === "research" ? "compute" : "credits",
        status, reason, progress: q && q.item === item ? q.progress : 0, time: def.time });
    };
    for (const [item, b] of Object.entries(tech.buildings)) if (b.buildable !== false) add(item, { ...b, kind: "building" }, b.category);
    for (const [item, u] of Object.entries(tech.units)) add(item, { ...u, kind: "unit" }, u.category);
    for (const [item, r] of Object.entries(tech.research)) add(item, { ...r, kind: "research", prereq: ["rd_lab"], time: 15 }, "research");
    return out;
  }

  /** Can `owner` put building `item` with its top-left cell at (cx, cy)? {ok, reason, cells}. */
  function canPlace(owner, item, cx, cy, { ignore = 0 } = {}) {
    const b = tech.buildings[item];
    if (!b) return { ok: false, reason: "Unknown building", cells: [] };
    const [w, h] = b.size;
    const cells = [];
    let reason = "";
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = cx + i, y = cy + j;
        if (!grid.inBounds(x, y)) { reason = "Off the map"; continue; }
        const c = y * grid.W + x;
        cells.push(c);
        if (occupied[c]) reason ||= "Blocked by a building";
        else if (baseCost[c] <= 0) reason ||= "Can't build on water or rock";
      }
    }
    if (!reason) {
      const x0 = grid.ox + cx, y0 = grid.oy + cy;
      const blocker = entities.find((e) => e.kind !== "building" && e.id !== ignore
        && e.x + e.radius > x0 && e.x - e.radius < x0 + w && e.y + e.radius > y0 && e.y - e.radius < y0 + h);
      if (blocker) reason = "Units in the way";
    }
    if (!reason && item !== "site_office") {
      const R = eco.build_radius;
      const near = entities.some((e) => e.kind === "building" && e.owner === owner
        && cx - R < e.cx + e.w && cx + w + R > e.cx && cy - R < e.cy + e.h && cy + h + R > e.cy);
      if (!near) reason = "Too far from your base";
    }
    return { ok: !reason, reason, cells };
  }

  // --- commands ----------------------------------------------------------------------------------------------------

  function issue(cmd) {
    const c = { ...cmd, tick: cmd.tick ?? tick + 1 };
    if (!queue.has(c.tick)) queue.set(c.tick, []);
    queue.get(c.tick).push(c);
    return c;
  }

  const byId = (ids) => {
    const want = new Set(ids);
    return entities.filter((e) => want.has(e.id));
  };

  /** Free cells around a target for n units: breadth-first from the target over passable cells. */
  function slotsAround(target, n) {
    const out = [];
    const seen = new Set([target]);
    let ring = [target];
    while (ring.length && out.length < n) {
      const next = [];
      for (const c of ring) {
        if (grid.passable(c)) out.push(c);
        if (out.length >= n) break;
        const cx = c % grid.W, cy = (c / grid.W) | 0;
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
          if (!grid.inBounds(cx + dx, cy + dy)) continue;
          const j = (cy + dy) * grid.W + cx + dx;
          if (!seen.has(j)) { seen.add(j); next.push(j); }
        }
      }
      ring = next;
    }
    return out;
  }

  /** Send one unit along a path to (tx, ty). Returns false when there is no way there. */
  function routeTo(e, tx, ty, groupSpeed = 0) {
    const from = grid.nearestPassable(grid.cellAt(e.x, e.y));
    const to = grid.nearestPassable(grid.cellAt(tx, ty));
    const cells = smoothPath(grid, findPath(grid, from, to));
    if (!cells) { e.path = null; e.moving = false; return false; }
    const pts = cells.slice(1).map((c) => grid.center(c));
    if (pts.length) pts[pts.length - 1] = grid.cellAt(tx, ty) === to ? [tx, ty] : grid.center(to);
    else pts.push(grid.cellAt(tx, ty) === to ? [tx, ty] : grid.center(to));
    e.path = pts;
    e.wp = 0;
    e.groupSpeed = groupSpeed;
    e.moving = true;
    return true;
  }

  function doMove(cmd) {
    const units = byId(cmd.ids).filter((e) => e.speed > 0);
    if (!units.length) return;
    for (const e of units) if (e.job) e.job.state = "idle"; // a direct order takes a haul crawler off its round
    const target = grid.nearestPassable(grid.cellAt(cmd.x, cmd.y));
    if (target < 0) return;
    const groupSpeed = units.length > 1 ? Math.min(...units.map((e) => e.speed)) : 0;
    // Infantry pack two to a cell; vehicles one.
    const need = units.reduce((a, e) => a + (e.kind === "infantry" ? 0.5 : 1), 0);
    const slots = slotsAround(target, Math.ceil(need) + 1);
    // Greedy assignment: the unit nearest each slot (slots in order from the target outwards) takes it.
    const free = [...units];
    let s = 0, half = null;
    while (free.length) {
      const slot = slots[Math.min(s, slots.length - 1)];
      const [sx, sy] = grid.center(slot);
      let best = 0, bd = Infinity;
      free.forEach((e, k) => {
        const d = (e.x - sx) ** 2 + (e.y - sy) ** 2;
        if (d < bd - 1e-9) { bd = d; best = k; }
      });
      const e = free.splice(best, 1)[0];
      let tx = sx, ty = sy;
      if (e.kind === "infantry") {
        if (half === slot) { tx += 0.22; ty += 0.18; half = null; s++; } else { tx -= 0.22; ty -= 0.18; half = slot; }
      } else s++;
      if (units.length === 1 && grid.cellAt(cmd.x, cmd.y) === slot) { tx = cmd.x; ty = cmd.y; }
      routeTo(e, tx, ty, groupSpeed);
    }
  }

  function doDeploy(cmd) {
    const m = byId([cmd.id])[0];
    if (!m || m.type !== "mobile_camp") return;
    const [w, h] = tech.buildings.site_office.size;
    const cx = Math.round(m.x - grid.ox - w / 2), cy = Math.round(m.y - grid.oy - h / 2);
    if (!canPlace(m.owner, "site_office", cx, cy, { ignore: m.id }).ok) return;
    entities.splice(entities.indexOf(m), 1);
    spawnBuilding({ type: "site_office", owner: m.owner, cx, cy });
  }

  function doBuild(cmd) {
    const def = defOf(cmd.item);
    if (!def) return;
    const P = player(cmd.owner);
    const category = def.category;
    if (P.queues[category] || !prereqsMet(cmd.owner, cmd.item)) return;
    if (def.kind === "research") {
      if (P.researched.includes(cmd.item) || P.compute < def.compute) return;
      P.compute -= def.compute;
      P.queues.research = { item: cmd.item, progress: 0, ready: false, cost: def.compute, time: 15 };
      return;
    }
    if (P.credits < def.cost) return;
    P.credits -= def.cost;
    P.queues[category] = { item: cmd.item, progress: 0, ready: false, cost: def.cost, time: Math.max(0.05, def.time) };
  }

  function doCancel(cmd) {
    const P = player(cmd.owner);
    const q = P.queues[cmd.category];
    if (!q) return;
    if (cmd.category === "research") P.compute += q.cost;
    else P.credits += q.cost;
    P.queues[cmd.category] = null;
  }

  function doPlace(cmd) {
    const P = player(cmd.owner);
    const def = tech.buildings[cmd.item];
    if (!def) return;
    const q = P.queues[def.category];
    if (!q || q.item !== cmd.item || !q.ready) return;
    if (!canPlace(cmd.owner, cmd.item, cmd.cx, cmd.cy).ok) return;
    P.queues[def.category] = null;
    spawnBuilding({ type: cmd.item, owner: cmd.owner, cx: cmd.cx, cy: cmd.cy });
  }

  function doHarvest(cmd) {
    for (const e of byId(cmd.ids)) {
      if (!e.job) continue;
      e.job.state = "seek";
      e.job.near = cmd.x != null ? [cmd.x, cmd.y] : null;
    }
  }

  function apply(cmd) {
    switch (cmd.type) {
      case "move": return doMove(cmd);
      case "stop": for (const e of byId(cmd.ids)) { e.path = null; e.moving = false; if (e.job) e.job.state = "idle"; } return;
      case "harvest": return doHarvest(cmd);
      case "deploy": return doDeploy(cmd);
      case "build": return doBuild(cmd);
      case "cancel": return doCancel(cmd);
      case "place": return doPlace(cmd);
      case "rally": for (const b of byId([cmd.id])) if (b.kind === "building") b.rally = [cmd.x, cmd.y]; return;
      case "export": player(cmd.owner).exportRaw = !!cmd.on; return;
      default: return;
    }
  }

  // --- economy -------------------------------------------------------------------------------------------------------

  function updatePower() {
    for (const P of Object.values(players)) { P.power.supply = 0; P.power.demand = 0; }
    for (const e of entities) {
      if (e.kind !== "building") continue;
      const p = tech.buildings[e.type].power || 0;
      const P = player(e.owner);
      if (p >= 0) P.power.supply += p;
      else P.power.demand -= p;
    }
    for (const P of Object.values(players)) {
      const r = P.power.demand > 0 ? Math.min(1, P.power.supply / P.power.demand) : 1;
      P.power.ratio = r;
      P.power.factor = Math.max(eco.low_power_floor, r);
    }
    for (const e of entities) if (e.kind === "building") e.powered = player(e.owner).power.ratio >= 1;
  }

  const researchMult = (P, key) => P.researched.reduce((m, r) => m * (tech.research[r]?.effect?.[key] || 1), 1);

  function produce(P) {
    for (const category of CATEGORIES) {
      const q = P.queues[category];
      if (!q || q.ready) continue;
      if (category !== "research" && category !== "buildings" && category !== "defences") {
        // Units need their factory standing.
        const prod = entities.find((e) => e.kind === "building" && e.owner === P.id && e.type === PRODUCER[category]);
        if (!prod) continue;
      }
      q.progress = Math.min(1, q.progress + (DT / q.time) * P.power.factor);
      if (q.progress < 1) continue;
      if (category === "research") {
        P.researched.push(q.item);
        P.queues.research = null;
      } else if (category === "infantry" || category === "vehicles") {
        const prod = entities.find((e) => e.kind === "building" && e.owner === P.id && e.type === PRODUCER[category]);
        const [x, y] = exitPoint(prod);
        const u = spawnUnit({ type: q.item, owner: P.id, x, y, dir: Math.PI / 2 });
        if (prod.rally && !u.job) routeTo(u, prod.rally[0], prod.rally[1]);
        P.queues[category] = null;
      } else q.ready = true; // a building waits to be placed
    }
  }

  function refine(P) {
    const procs = entities.filter((e) => e.kind === "building" && e.owner === P.id && e.type === "ore_processor").length;
    if (procs && P.stock > 0) {
      const amt = Math.min(P.stock, eco.refine_per_second * procs * DT * P.power.factor * researchMult(P, "refine_rate"));
      P.stock -= amt;
      const tier = owned(P.id, "battery_fab") ? eco.tiers.manufactured : eco.tiers.refined;
      P.credits += amt * eco.ore_value * tier;
      P.earned += amt * eco.ore_value * tier;
    }
    for (const e of entities) {
      if (e.kind === "building" && e.owner === P.id && tech.buildings[e.type].compute) {
        P.compute += tech.buildings[e.type].compute * DT * P.power.factor;
      }
    }
  }

  /** The ore cell nearest (x, y) (squared distance, ties by cell index), or -1. */
  function nearestOre(x, y, maxDist = Infinity) {
    let best = -1, bd = maxDist * maxDist;
    for (let c = 0; c < grid.size; c++) {
      if (ore.amount[c] <= 0) continue;
      const [cx, cy] = grid.center(c);
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  function nearestProcessor(e) {
    let best = null, bd = Infinity;
    for (const b of entities) {
      if (b.kind !== "building" || b.owner !== e.owner || b.type !== "ore_processor") continue;
      const d = (b.x - e.x) ** 2 + (b.y - e.y) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // Haul crawler round: seek ore → drive there → mine until full → drive to a processor's dock → unload → repeat.
  function harvest(e) {
    const J = e.job;
    const P = player(e.owner);
    e.speedMult = researchMult(P, "truck_speed");
    switch (J.state) {
      case "idle":
        return;
      case "seek": {
        if (J.load >= eco.truck_capacity) { J.state = "return"; return; }
        const [sx, sy] = J.near || [e.x, e.y];
        const c = nearestOre(sx, sy);
        J.near = null;
        if (c < 0) { J.state = J.load > 0 ? "return" : "idle"; return; }
        J.cell = c;
        const [tx, ty] = grid.center(c);
        if (!routeTo(e, tx, ty)) { J.state = "idle"; return; }
        J.state = "goto";
        return;
      }
      case "goto":
        if (e.moving) return;
        J.state = grid.cellAt(e.x, e.y) === J.cell && ore.amount[J.cell] > 0 ? "mine" : "seek";
        return;
      case "mine": {
        const c = grid.cellAt(e.x, e.y);
        const take = Math.min(eco.harvest_per_second * DT, ore.amount[c], eco.truck_capacity - J.load);
        ore.amount[c] -= take;
        if (ore.amount[c] <= 1e-6) { ore.amount[c] = 0; ore.kind[c] = 0; }
        J.load += take;
        if (J.load >= eco.truck_capacity - 1e-6) { J.load = eco.truck_capacity; J.state = "return"; }
        else if (ore.amount[c] <= 0) {
          const next = nearestOre(e.x, e.y, 3);
          if (next >= 0) { J.cell = next; const [tx, ty] = grid.center(next); routeTo(e, tx, ty); J.state = "goto"; }
          else J.state = J.load > 0 ? "return" : "seek";
        }
        return;
      }
      case "return": {
        const proc = nearestProcessor(e);
        if (!proc) return; // wait with the load until there is a processor
        J.proc = proc.id;
        const [dx, dy] = exitPoint(proc);
        if (!routeTo(e, dx, dy)) return;
        J.state = "docking";
        return;
      }
      case "docking": {
        if (e.moving) return;
        const proc = entities.find((b) => b.id === J.proc);
        if (!proc) { J.state = "return"; return; }
        const [dx, dy] = exitPoint(proc);
        J.state = Math.hypot(e.x - dx, e.y - dy) < 0.9 ? "unload" : "return";
        return;
      }
      case "unload": {
        const amt = Math.min(eco.unload_per_second * DT, J.load);
        J.load -= amt;
        if (P.exportRaw) {
          P.credits += amt * eco.ore_value * eco.tiers.raw;
          P.earned += amt * eco.ore_value * eco.tiers.raw;
        } else P.stock += amt;
        if (J.load <= 1e-6) { J.load = 0; J.state = "seek"; }
        return;
      }
      default:
    }
  }

  // --- movement ------------------------------------------------------------------------------------------------------

  function move(e) {
    if (!e.moving || !e.path) return;
    const terrain = grid.costAt(grid.cellAt(e.x, e.y)) || 1;
    let budget = ((e.groupSpeed || e.speed) * (e.speedMult || 1) * DT) / terrain;
    while (budget > 0 && e.wp < e.path.length) {
      const [tx, ty] = e.path[e.wp];
      const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy);
      if (d > 1e-9) e.dir = Math.atan2(dy, dx);
      if (d <= budget + ARRIVE) {
        e.x = tx;
        e.y = ty;
        budget -= d;
        e.wp++;
      } else {
        e.x += (dx / d) * budget;
        e.y += (dy / d) * budget;
        budget = 0;
      }
    }
    if (e.wp >= e.path.length) { e.moving = false; e.path = null; }
  }

  // Separation: overlapping units push apart (moving units push harder), never into a blocked cell.
  function separate() {
    const B = new Map();
    const units = entities.filter((e) => e.kind !== "building");
    for (const e of units) {
      const k = Math.floor(e.x / 2) * 65536 + Math.floor(e.y / 2);
      if (!B.has(k)) B.set(k, []);
      B.get(k).push(e);
    }
    for (const a of units) {
      const bx = Math.floor(a.x / 2), by = Math.floor(a.y / 2);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (const b of B.get((bx + i) * 65536 + by + j) || []) {
            if (b.id <= a.id) continue;
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), min = a.radius + b.radius;
            if (d >= min) continue;
            const ux = d > 1e-6 ? dx / d : Math.cos(a.id * 2.399), uy = d > 1e-6 ? dy / d : Math.sin(a.id * 2.399);
            const push = (min - d) * 0.5;
            const wa = a.moving && !b.moving ? 0.25 : !a.moving && b.moving ? 0.75 : 0.5;
            nudge(a, -ux * push * 2 * wa, -uy * push * 2 * wa);
            nudge(b, ux * push * 2 * (1 - wa), uy * push * 2 * (1 - wa));
          }
        }
      }
    }
  }
  function nudge(e, dx, dy) {
    const nx = e.x + dx, ny = e.y + dy;
    if (grid.passable(grid.cellAt(nx, ny))) { e.x = nx; e.y = ny; }
  }

  // --- fog of war ----------------------------------------------------------------------------------------------------

  const disks = new Map();
  const disk = (r) => {
    if (!disks.has(r)) {
      const out = [];
      const R = Math.ceil(r);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (dx * dx + dy * dy <= r * r) out.push([dx, dy]);
      disks.set(r, out);
    }
    return disks.get(r);
  };
  let fogVersion = 0;
  function updateFog() {
    for (const o of Object.keys(fog)) fog[o].visible.fill(0);
    for (const e of entities) {
      const f = fogFor(e.owner);
      const cx = Math.floor(e.x - grid.ox), cy = Math.floor(e.y - grid.oy);
      for (const [dx, dy] of disk(e.sight)) {
        const x = cx + dx, y = cy + dy;
        if (!grid.inBounds(x, y)) continue;
        const c = y * grid.W + x;
        f.visible[c] = 1;
        f.explored[c] = 1;
      }
    }
    fogVersion++;
  }
  updatePower();
  updateFog();

  // --- tick ----------------------------------------------------------------------------------------------------------

  function step() {
    tick++;
    for (const e of entities) { e.px = e.x; e.py = e.y; }
    const cmds = queue.get(tick);
    if (cmds) {
      queue.delete(tick);
      for (const c of cmds) apply(c);
    }
    updatePower();
    for (const P of Object.values(players)) { produce(P); refine(P); }
    for (const e of entities) if (e.job) harvest(e);
    for (const e of entities) move(e);
    separate();
    if (tick % FOG_EVERY === 0) updateFog();
  }

  /** FNV-1a over tick, every entity's id and position (to 1 m) and every player's credits and stock. */
  function hash() {
    let h = 0x811c9dc5;
    const mix = (v) => {
      h ^= v & 0xffff; h = Math.imul(h, 0x01000193);
      h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 0x01000193);
    };
    mix(tick);
    for (const e of entities) { mix(e.id); mix(Math.round(e.x * 1000)); mix(Math.round(e.y * 1000)); }
    for (const P of Object.values(players)) { mix(Math.round(P.credits)); mix(Math.round(P.stock)); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  return {
    grid, entities, fog, types, tech, eco, players, ore, issue, step, hash, rng, canPlace, options, prereqsMet,
    spawn: spawnUnit, spawnBuilding, player, exitPoint,
    get tick() { return tick; },
    get fogVersion() { return fogVersion; },
    pending: () => [...queue.values()].flat(),
  };
}
