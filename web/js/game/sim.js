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
//   scenario.players[k].notYet = {items, why}: items that player can't build yet in this mission (shown locked, with why)
//   economy.brownout_damage / brownout_floor: short of power, buildings that draw it slowly lose health (never below the floor)
//   sim.canPlace(owner, item, cx, cy) → {ok, reason}; sim.options(owner) → build menu with each item's status
//   sim.hash()              a checksum of the state (for replay tests)
//
// Commands (all carry `tick` once issued):
//   {type: "move", ids, x, y}        a group moves to slots around the point at its slowest unit's speed
//   {type: "stop", ids}
//   {type: "harvest", ids, x, y}     haul crawlers mine the ore nearest the point, then keep harvesting
//   {type: "deploy", id}             a mobile camp unpacks into a Site Office where it stands
//   {type: "build", owner, item, n?} start a building, unit or research item; if that tab is busy, queue it (n of them,
//                                    up to 9 waiting a tab). A queued item is paid for when it starts.
//   {type: "cancel", owner, category, item?, all?}  take one `item` off that tab (the last queued, else the one in
//                                    progress, refunded); all = every one of it; no item = the one in progress
//   {type: "place", owner, item, cx, cy}  put a finished building down with its top-left cell at (cx, cy)
//   {type: "rally", id, x, y}        new units from this building gather there
//   {type: "export", owner, on}      export raw ore: haul crawlers are paid 1x at unload, instead of feeding the processors
//   {type: "attack", ids, target}    chase and fire at one enemy until it dies
//   {type: "attackmove", ids, x, y}  move, fighting anything met on the way
//   {type: "capture", ids, target}   lobbyists walk into an enemy building and take it over
//   {type: "board", ids, target}     foot units climb into a transport (units.json "transport"); they leave the map
//   {type: "unload", ids}            transports put everyone aboard on the nearest dry land
//   {type: "sell", id}               sell a building (50% back; the Compact's kickbacks: 100%)
//   {type: "repair", ids, on?}       repair buildings (on: true/false, else toggle): health comes back over time,
//                                    paid as it goes (economy.repair_per_second of max hp, economy.repair_cost of the
//                                    build price for a full repair); it stalls while you can't pay and ends at full
//   {type: "surge", owner}           the Collective's Vibe surge, when the meter is full
//   {type: "autopilot", owner, on}   hand a player's side to its AI (on) or to the human (off): the cold open
//   {type: "lock", owner, on}        stop a player's build queues taking orders (the Core has the stack)
//   {type: "assault", ids}           the Attack command: these units go on assault and pick their own targets,
//                                    deadliest first, then the base in a sensible order (game/tactics.js). Any
//                                    move, stop, attack, attackmove, capture or harvest order without keepAssault
//                                    takes a unit off assault (the tactics' own orders carry keepAssault).
//
// Combat (M4): units and armed buildings auto-target the nearest visible enemy in range; idle units chase what they
// see within a leash of their post, and return fire. Damage = weapon damage × vs[target armour]; shells, flames and
// rockets splash. sim.events lists what happened this tick (shots, hits, deaths, "attacked", "built", "unit",
// "captured", "sold", "surge") for the renderer and the callouts; sim.result is {winner, losers} once one side stands.
// sim.addController(fn) runs fn(sim) every tick before commands apply (the enemy AI, game/ai.js; missions,
// game/mission.js). A mission can end the battle itself (sim.end(result)), add events (sim.event(ev)) and deal damage
// (sim.damage(target, amount, source)); with scenario.rules.autoResult === false the sim never ends it on its own.
// Scenario extras: a unit's `tag` is kept on the entity (e.g. "commander"); `reveal: [[col, row, radius], ...]`
// marks ground as explored for every human player; a player's `autopilot: true` starts their side on its AI.
//
// The economy is the spec's thesis: raw ore exported pays 1x at once; refined by an Ore Processor it pays 3x, but
// over time; with a powered Battery Fab, manufactured, 10x. Power supply versus demand scales every production
// rate (never below economy.low_power_floor) and switches turrets off when short.
import { createGrid, withCost } from "./grid.js";
import { findPath, smoothPath, regionsOf, nearestInRegion } from "./path.js";
import { mulberry32 } from "./rng.js";
import { assaultStep, ASSAULT_EVERY } from "./tactics.js";

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
const FOG_EVERY = 4; // ticks between visibility updates (5 a second)
const ARRIVE = 0.05; // km: close enough to a waypoint
const STALL_TICKS = 30, STALL_NEAR = 1.2; // the jam breaker (move): 1.5 s without getting closer, within ~a cell or so
export const ORE_KINDS = ["none", "iron", "lithium", "copper", "rare_earth"];
const CATEGORIES = ["buildings", "defences", "infantry", "vehicles", "beasts", "research"];
const SCAN_EVERY = 4; // ticks between target scans
const LEASH = 7; // km an idle unit chases from its post before going back
const VIBE_PER_DAMAGE = 1 / 20; // Collective Vibe per point of damage dealt
const SURGE_TICKS = 15 * 20, SURGE_BOOST = 1.4;
const PROJECTILE_SPEED = { bullet: 40, shell: 14, rocket: 10, missile: 9, flame: 8, bite: 200, laser: 120 }; // km per second

const DEFAULT_TECH = {
  economy: {
    start_credits: 0, ore_value: 1, tiers: { raw: 1, refined: 3, manufactured: 10 }, truck_capacity: 200,
    harvest_per_second: 25, unload_per_second: 100, retainer: 0, unit_cap: 0, brownout_damage: 0, brownout_floor: 0.25, refine_per_second: 40, build_radius: 4, low_power_floor: 0.25,
    sell_refund: 0.5, kickback_refund: 1, free_crawler_after: 0, repair_per_second: 0.05, repair_cost: 0.5, repair_value_default: 2000,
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
  let events = []; // this tick's events, for the renderer and callouts
  const controllers = [];
  const projectiles = [];
  let result = null;
  const baseCost = Float32Array.from(grid.cost); // the terrain's own cost, under any buildings
  const occupied = new Int32Array(grid.size); // building id per cell, 0 = none
  // Movement layers (Portland): land units use the grid itself; amphibious units (units.json "amphibious") also cross
  // water; naval units ("naval") only water. Each layer keeps its own terrain cost; buildings block every layer.
  const waterIds = new Set((grid.tables?.ground || []).filter((g) => g.key === "deep" || g.key === "shallows").map((g) => g.id));
  const water = new Uint8Array(grid.size);
  for (let i = 0; i < grid.size; i++) water[i] = waterIds.has(grid.ground[i]) ? 1 : 0;
  const WATER_COST = 1;
  const layerBase = {
    amphibious: Float32Array.from(baseCost, (c, i) => (water[i] ? WATER_COST : c)),
    naval: Float32Array.from(baseCost, (c, i) => (water[i] ? WATER_COST : 0)),
  };
  const layers = { land: grid };
  for (const k of Object.keys(layerBase)) layers[k] = withCost(grid, Float32Array.from(layerBase[k]));
  const modeOf = (e) => (types[e.type]?.naval ? "naval" : types[e.type]?.amphibious ? "amphibious" : "land");
  const layerOf = (e) => layers[modeOf(e)];
  // The bare terrain of each layer (no buildings), for its connected regions (pathing never searches across them).
  const bareLayers = { land: withCost(grid, baseCost), ...Object.fromEntries(Object.keys(layerBase).map((k) => [k, withCost(grid, layerBase[k])])) };
  const inWater = (e) => water[grid.cellAt(e.x, e.y)] === 1;

  // --- players ---------------------------------------------------------------------------------------------------
  const players = {};
  const player = (id) => (players[id] ??= {
    id, faction: "collective", credits: 0, stock: 0, exportRaw: false, compute: 0, researched: [], earned: 0,
    vibe: 0, surge: 0, kills: 0, losses: 0, defeated: false, autopilot: null, locked: false,
    power: { supply: 0, demand: 0, ratio: 1, factor: 1 },
    queues: Object.fromEntries(CATEGORIES.map((c) => [c, null])), // {item, progress 0..1, ready, cost}
    backlog: Object.fromEntries(CATEGORIES.map((c) => [c, []])), // items waiting their turn, unpaid
  });
  for (const p of scenario.players || []) {
    const P = player(p.id);
    P.credits = p.credits ?? eco.start_credits;
    P.faction = p.faction || "collective";
    P.team = p.team ?? p.id;
    P.human = !!p.human;
    if (p.autopilot) P.autopilot = true;
    // The campaign's tech ladder: items this player may not build yet in this mission ({items, why}), C&C style.
    // Core Zero's retainer: on top of the raw price, its loyal operation is paid this multiple of every load it ships
    // (economy.retainer, for the Deep Seam's commander; a scenario can set players[k].retainer). It keeps the Deep
    // Seam's campaign as rich per trip as the Collective's processors; only the Collective climbs to the 10x fab.
    P.retainer = p.retainer ?? (p.human && (p.faction || "collective") === "deepseam" ? eco.retainer || 0 : 0);
    if (p.unitCap != null) P.unitCap = p.unitCap;
    if (p.shareSight) P.shareSight = true;
    if (p.notYet) { P.notYet = new Set(p.notYet.items || []); P.notYetWhy = p.notYet.why || "Not yet"; }
    owners.add(p.id);
  }

  // --- spawning ----------------------------------------------------------------------------------------------------
  function spawnUnit({ type, owner, x, y, dir = 0, tag = null }) {
    const t = types[type];
    if (!t) throw new Error(`unknown unit type "${type}"`);
    const e = {
      id: nextId++, type, owner, x, y, px: x, py: y, dir, kind: t.kind, speed: t.speed, radius: t.radius, sight: t.sight,
      path: null, wp: 0, groupSpeed: 0, moving: false, hp: t.hp || 100, maxHp: t.hp || 100, armour: t.armour || "light",
      weapon: t.weapon || null, flies: !!t.flies, capture: !!t.capture, cooldown: 0, target: 0, order: null, guard: [x, y],
    };
    if (tag) e.tag = tag;
    if (type === "haul_crawler" || type === "armoured_truck") e.job = { state: "seek", load: 0, cell: -1, wait: 0 };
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
      radius: Math.max(w, h) / 2, sight: b.sight || 4 + Math.max(w, h) / 2, speed: 0, hp: b.hp || 500, maxHp: b.hp || 500,
      armour: "structure", weapon: b.weapon || null, cooldown: 0, target: 0, rally: null, powered: true, role: b.role,
    };
    e.px = e.x;
    e.py = e.y;
    for (const c of cells) {
      occupied[c] = e.id;
      if (b.mine) continue; // a buoy mine floats: everything passes over it (and sets it off)
      grid.cost[c] = 0;
      for (const k of Object.keys(layerBase)) layers[k].cost[c] = 0;
    }
    entities.push(e);
    owners.add(owner);
    player(owner);
    events.push({ type: "built", id: e.id, owner, item: type });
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
      const c = grid.cellAt(x, y), L = layers[modeOf({ type: u.type })];
      if (!types[u.type]?.flies && !L.passable(c)) {
        const free = L.nearestPassable(c);
        if (free < 0) continue;
        [x, y] = grid.center(free);
      }
      const e = spawnUnit({ type: u.type, owner: u.owner, x, y, dir: u.dir || 0, tag: k === 0 ? u.tag || null : null });
      if (u.group) e.group = u.group; // every unit of the entry (an escort's convoy, a squad to rescue)
      if (u.joins != null) e.joins = u.joins; // stranded: joins that player when one of its units comes within JOIN_KM
    }
  }
  // Barges that start loaded (a landing from the sea): {cell, owner, cargo: [unit types]}.
  for (const b of scenario.loadBarges || []) {
    const barge = spawnUnit({ type: "bilge_barge", owner: b.owner, x: grid.ox + b.cell[0], y: grid.oy + b.cell[1], dir: b.dir || Math.PI });
    for (const t of b.cargo || []) stow(barge, spawnUnit({ type: t, owner: b.owner, x: barge.x, y: barge.y }));
  }
  // `hp` (0..1) starts a building damaged: below half it smokes, below a quarter it burns.
  for (const b of scenario.buildings || []) {
    const e = spawnBuilding({ type: b.type, owner: b.owner, cx: b.cell[0], cy: b.cell[1] });
    if (b.hp > 0 && b.hp < 1) e.hp = Math.max(1, Math.round(e.maxHp * b.hp));
  }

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
  for (const [c0, r0, R] of scenario.reveal || []) {
    for (const P of Object.values(players)) {
      if (!P.human) continue;
      const f = fogFor(P.id);
      for (let j = Math.floor(r0 - R); j <= Math.ceil(r0 + R); j++) {
        for (let i = Math.floor(c0 - R); i <= Math.ceil(c0 + R); i++) {
          if (grid.inBounds(i, j) && Math.hypot(i + 0.5 - c0, j + 0.5 - r0) <= R) f.explored[j * grid.W + i] = 1;
        }
      }
    }
  }

  // --- tech --------------------------------------------------------------------------------------------------------
  const owned = (owner, type) => entities.some((e) => e.kind === "building" && e.owner === owner && e.type === type);
  const ownsRole = (owner, role) => entities.some((e) => e.kind === "building" && e.owner === owner && tech.buildings[e.type]?.role === role);
  const producerOf = (owner, category) => entities.find((e) => e.kind === "building" && e.owner === owner && tech.buildings[e.type]?.produces === category);
  const factionOk = (owner, def) => !def.faction || [].concat(def.faction).includes(player(owner).faction);
  const defOf = (item) => tech.buildings[item] ? { ...tech.buildings[item], kind: "building" }
    : tech.units[item] ? { ...tech.units[item], kind: "unit" }
      : tech.research[item] ? { ...tech.research[item], category: "research", kind: "research", prereq: ["rd_lab"] } : null;
  const notYet = (owner, item) => !!player(owner).notYet?.has(item);
  const prereqsMet = (owner, item) => !notYet(owner, item) && (defOf(item)?.prereq || []).every((t) => owned(owner, t));

  /** The build menu for a player: every buildable item with {item, name, category, cost, status, reason, progress}. */
  /** A player's units (barge passengers included) against economy.unit_cap: 0 means no cap. */
  function unitCount(owner) {
    let n = 0;
    for (const e of entities) if (e.owner === owner && e.kind !== "building" && e.hp > 0) n += 1 + (e.cargo?.length || 0);
    return n;
  }
  // A scenario player can carry its own cap (players[k].unitCap): AI sides in a big battle keep the frame rate.
  const capOf = (owner) => player(owner).unitCap ?? eco.unit_cap;
  const atCap = (owner) => capOf(owner) > 0 && unitCount(owner) >= capOf(owner);

  function options(owner) {
    const P = player(owner);
    const capped = atCap(owner);
    const out = [];
    const add = (item, def, category) => {
      const q = P.queues[category];
      let status = "available", reason = "";
      if (def.kind === "research" && P.researched.includes(item)) { status = "done"; reason = "Researched"; }
      else if (notYet(owner, item)) { status = "locked"; reason = P.notYetWhy; }
      else if (!prereqsMet(owner, item)) {
        status = "locked";
        reason = `Needs ${(def.prereq || []).filter((t) => !owned(owner, t)).map((t) => tech.buildings[t]?.name || t).join(", ")}`;
      } else if (q && q.item === item) status = q.ready ? "ready" : "building";
      else if (capped && def.kind === "unit") { status = "locked"; reason = `Unit limit reached (${eco.unit_cap}): lose some to build more`; }
      else if (q) { status = "busy"; reason = "Queue busy"; }
      const cost = def.kind === "research" ? def.compute : def.cost;
      const queued = (q && q.item === item ? 1 : 0) + P.backlog[category].filter((b) => b === item).length;
      if (status === "busy" && queued) status = "queued";
      out.push({ item, name: def.name || types[item]?.name || item, category, cost, currency: def.kind === "research" ? "compute" : "credits",
        status, reason, progress: q && q.item === item ? q.progress : 0, time: def.time, queued });
    };
    for (const [item, b] of Object.entries(tech.buildings)) if (b.buildable !== false && factionOk(owner, b)) add(item, { ...b, kind: "building" }, b.category);
    for (const [item, u] of Object.entries(tech.units)) if (factionOk(owner, u)) add(item, { ...u, kind: "unit" }, u.category);
    for (const [item, r] of Object.entries(tech.research)) add(item, { ...r, kind: "research", prereq: ["rd_lab"], time: 15 }, "research");
    return out;
  }

  /** Can `owner` put building `item` with its top-left cell at (cx, cy)? {ok, reason, cells}. */
  function canPlace(owner, item, cx, cy, { ignore = 0, friendly = false } = {}) {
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
        else if (b.water) { if (!water[c]) reason ||= "Goes in the water"; }
        else if (baseCost[c] <= 0) reason ||= "Can't build on water or rock";
      }
    }
    if (!reason) {
      const x0 = grid.ox + cx, y0 = grid.oy + cy;
      const blocker = entities.find((e) => e.kind !== "building" && e.id !== ignore && !(friendly && e.owner === owner)
        && e.x + e.radius > x0 && e.x - e.radius < x0 + w && e.y + e.radius > y0 && e.y - e.radius < y0 + h);
      if (blocker) reason = "Units in the way";
    }
    if (!reason && b.role !== "hq") {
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
  function slotsAround(target, n, L = grid) {
    const out = [];
    const seen = new Set([target]);
    let ring = [target];
    while (ring.length && out.length < n) {
      const next = [];
      for (const c of ring) {
        if (L.passable(c)) out.push(c);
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
    if (e.flies) {
      e.path = [[Math.min(grid.ox + grid.W - 0.5, Math.max(grid.ox + 0.5, tx)), Math.min(grid.oy + grid.H - 0.5, Math.max(grid.oy + 0.5, ty))]];
      e.wp = 0;
      e.groupSpeed = groupSpeed;
      e.moving = true;
      return true;
    }
    const L = layerOf(e);
    const from = L.nearestPassable(grid.cellAt(e.x, e.y));
    let to = L.nearestPassable(grid.cellAt(tx, ty));
    const bare = bareLayers[modeOf(e)];
    // A target in another region (across water, behind a range) can't be reached: head for the nearest reachable
    // cell instead of letting A* search the whole map every time the unit re-plans.
    if (from >= 0 && to >= 0) {
      const R = regionsOf(bare);
      if (R[from] >= 0 && R[to] >= 0 && R[from] !== R[to]) { const near = nearestInRegion(bare, R, to, R[from]); if (near >= 0) { to = L.nearestPassable(near); [tx, ty] = grid.center(to); } }
    }
    // A route that failed is not searched again for two seconds (a failed A* walks the whole reachable map, and a unit
    // that keeps asking, a harvester walled off from its dock or a chaser after something it can't reach, would do it
    // every tick).
    if (e.noPath && e.noPath.to === to && tick < e.noPath.until) return false;
    const cells = smoothPath(L, findPath(L, from, to));
    if (!cells) { e.path = null; e.moving = false; e.noPath = { to, until: tick + 40 }; return false; }
    e.noPath = null;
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
    for (const e of units) {
      if (e.job) { e.job.state = "idle"; e.job.resume = true; } // a move takes a crawler off its round, until it arrives
      e.order = { type: cmd.attackmove ? "attackmove" : "move", x: cmd.x, y: cmd.y };
      e.target = 0;
    }
    // A group that all swims (or all sails) moves on its own layer, so it can be sent out over the water.
    const L = units.every((e) => modeOf(e) === modeOf(units[0])) ? layerOf(units[0]) : units.every((e) => modeOf(e) !== "land") ? layers.amphibious : grid;
    const target = L.nearestPassable(grid.cellAt(cmd.x, cmd.y));
    if (target < 0) return;
    const groupSpeed = units.length > 1 ? Math.min(...units.map((e) => e.speed)) : 0;
    // Infantry pack two to a cell; vehicles one.
    const need = units.reduce((a, e) => a + (e.kind === "infantry" ? 0.5 : 1), 0);
    const slots = slotsAround(target, Math.ceil(need) + 1, L);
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
      e.guard = [tx, ty];
      e.order.x = tx;
      e.order.y = ty;
    }
  }

  const ofTeam = (a, b) => player(a).team === player(b).team;

  function doAttack(cmd) {
    const t = byId([cmd.target])[0];
    if (!t) return;
    for (const e of byId(cmd.ids)) {
      if (!e.weapon || e.kind === "building" || ofTeam(e.owner, t.owner)) continue;
      if (e.job) e.job.state = "idle";
      e.order = { type: "attack", target: t.id };
      e.target = t.id;
      e.repath = 0;
    }
  }

  function doCapture(cmd) {
    const t = byId([cmd.target])[0];
    if (!t || t.kind !== "building") return;
    for (const e of byId(cmd.ids)) {
      if (!e.capture || ofTeam(e.owner, t.owner)) continue;
      e.order = { type: "capture", target: t.id };
      const [dx, dy] = exitPoint(t);
      routeTo(e, dx, dy);
    }
  }

  function doSell(cmd) {
    const b = byId([cmd.id])[0];
    if (!b || b.kind !== "building") return;
    const def = tech.buildings[b.type];
    const P = player(b.owner);
    const k = P.faction === "compact" ? eco.kickback_refund : eco.sell_refund; // the Compact's kickbacks
    P.credits += (def.cost || 0) * k * (b.hp / b.maxHp);
    events.push({ type: "sold", id: b.id, owner: b.owner, item: b.type, kickback: P.faction === "compact" });
    removeEntity(b);
  }

  /** Repairing buildings heal a little each tick and pay for it; no money, no progress (the order stays). */
  function repairStep() {
    for (const b of entities) {
      if (!b.repairing || b.hp <= 0) continue;
      if (b.hp >= b.maxHp) { b.repairing = false; events.push({ type: "repaired", id: b.id, owner: b.owner, x: b.x, y: b.y }); continue; }
      const P = player(b.owner), def = tech.buildings[b.type] || {};
      const heal = Math.min(b.maxHp - b.hp, (b.maxHp * (eco.repair_per_second ?? 0.05)) / 20);
      // Priced on the build cost; a building nobody buys (the Site Office, an HQ) on its mobile unit or a default.
      const value = def.cost || (def.mobile && tech.units?.[def.mobile]?.cost) || (eco.repair_value_default ?? 2000);
      const price = (value * (eco.repair_cost ?? 0.5) * heal) / b.maxHp;
      if (P.credits < price) { if (!b.repairStalled) events.push({ type: "repair-stalled", id: b.id, owner: b.owner }); b.repairStalled = true; continue; }
      b.repairStalled = false;
      P.credits -= price;
      b.hp += heal;
    }
  }

  function doSurge(cmd) {
    const P = player(cmd.owner);
    if (P.faction !== "collective" || P.vibe < 100) return;
    P.vibe = 0;
    P.surge = SURGE_TICKS;
    events.push({ type: "surge", owner: P.id });
  }

  function doDeploy(cmd) {
    const m = byId([cmd.id])[0];
    const hq = m && Object.keys(tech.buildings).find((k) => tech.buildings[k].mobile === m.type);
    if (!hq) return;
    const [w, h] = tech.buildings[hq].size;
    const cx0 = Math.round(m.x - grid.ox - w / 2), cy0 = Math.round(m.y - grid.oy - h / 2);
    // Where it stands, or the nearest spot within 3 cells that fits; its own escort never blocks it (they step aside).
    let spot = null, why = "";
    for (let r = 0; r <= 3 && !spot; r++) {
      for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const ok = canPlace(m.owner, hq, cx0 + dx, cy0 + dy, { ignore: m.id, friendly: true });
        if (ok.ok) spot = [cx0 + dx, cy0 + dy];
        else if (r === 0) why = ok.reason;
      }
    }
    if (!spot) { events.push({ type: "deploy-failed", id: m.id, owner: m.owner, reason: why || "No room here", x: m.x, y: m.y }); return; }
    const [cx, cy] = spot;
    entities.splice(entities.indexOf(m), 1);
    spawnBuilding({ type: hq, owner: m.owner, cx, cy });
    // Anyone of ours standing on the new footprint steps just outside it.
    const x0 = grid.ox + cx, y0 = grid.oy + cy, x1 = x0 + w, y1 = y0 + h;
    for (const e of entities) {
      if (e.kind === "building" || e.owner !== m.owner || e.x < x0 - 0.2 || e.x > x1 + 0.2 || e.y < y0 - 0.2 || e.y > y1 + 0.2) continue;
      const out = [[x0 - 0.5, e.y], [x1 + 0.5, e.y], [e.x, y0 - 0.5], [e.x, y1 + 0.5]]
        .sort((a, b) => Math.hypot(a[0] - e.x, a[1] - e.y) - Math.hypot(b[0] - e.x, b[1] - e.y))
        .find(([x, y]) => grid.passable(grid.cellAt(x, y)));
      if (out) { e.x = out[0]; e.y = out[1]; e.px = e.x; e.py = e.y; e.path = null; e.moving = false; e.guard = [e.x, e.y]; }
    }
  }

  function doBuild(cmd) {
    const def = defOf(cmd.item);
    if (!def) return;
    const P = player(cmd.owner);
    const category = def.category;
    if (P.locked || !prereqsMet(cmd.owner, cmd.item) || !factionOk(cmd.owner, def)) return;
    if (P.queues[category] || P.backlog[category].length) {
      // The tab is busy: queue it (research items once each).
      const n = Math.max(1, Math.min(9, cmd.n || 1));
      for (let k = 0; k < n && P.backlog[category].length < 9; k++) {
        if (def.kind === "research" && (P.queues.research?.item === cmd.item || P.backlog.research.includes(cmd.item))) break;
        P.backlog[category].push(cmd.item);
      }
      return;
    }
    if (!startItem(P, cmd.item)) P.backlog[category].push(cmd.item); // not enough yet: it waits for the money
    for (let k = 1; k < Math.min(9, cmd.n || 1); k++) P.backlog[category].push(cmd.item);
  }

  /** Start building `item` now if it can be paid for; false if not (it then waits). */
  function startItem(P, item) {
    const def = defOf(item);
    if (!def) return false;
    const category = def.category;
    if (!prereqsMet(P.id, item) || !factionOk(P.id, def)) return false;
    if (def.kind === "research") {
      if (P.researched.includes(item) || P.compute < def.compute) return false;
      P.compute -= def.compute;
      P.queues.research = { item, progress: 0, ready: false, cost: def.compute, time: 15 };
      return true;
    }
    if (P.credits < def.cost) return false;
    P.credits -= def.cost;
    P.queues[category] = { item, progress: 0, ready: false, cost: def.cost, time: Math.max(0.05, def.time) };
    return true;
  }

  /** An idle tab takes the next queued item it can pay for (in order; one it cannot afford waits at the front). */
  function startNext(P, category) {
    if (P.queues[category] || P.locked) return;
    const next = P.backlog[category][0];
    if (next == null) return;
    const def = defOf(next);
    if (!def || (def.kind === "research" && P.researched.includes(next)) || !prereqsMet(P.id, next)) { P.backlog[category].shift(); return; }
    if (startItem(P, next)) P.backlog[category].shift();
  }

  function doCancel(cmd) {
    const P = player(cmd.owner);
    const cat = cmd.category, back = P.backlog[cat];
    const refundActive = () => {
      const q = P.queues[cat];
      if (!q) return false;
      if (cat === "research") P.compute += q.cost;
      else P.credits += q.cost;
      P.queues[cat] = null;
      return true;
    };
    if (!cmd.item) { refundActive(); return; }
    if (cmd.all) {
      P.backlog[cat] = back.filter((b) => b !== cmd.item);
      if (P.queues[cat]?.item === cmd.item) refundActive();
      return;
    }
    const k = back.lastIndexOf(cmd.item);
    if (k >= 0) back.splice(k, 1);
    else if (P.queues[cat]?.item === cmd.item) refundActive();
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

  const MANUAL = new Set(["move", "stop", "attack", "attackmove", "capture", "harvest", "board"]);
  function apply(cmd) {
    if (MANUAL.has(cmd.type) && !cmd.keepAssault && cmd.ids) for (const e of byId(cmd.ids)) { e.assault = false; e.assaultTarget = 0; }
    switch (cmd.type) {
      case "move": return doMove(cmd);
      case "stop": for (const e of byId(cmd.ids)) { e.path = null; e.moving = false; e.order = null; e.target = 0; e.guard = [e.x, e.y]; if (e.job) { e.job.state = "idle"; e.job.resume = false; } } return;
      case "harvest": return doHarvest(cmd);
      case "deploy": return doDeploy(cmd);
      case "build": return doBuild(cmd);
      case "cancel": return doCancel(cmd);
      case "place": return doPlace(cmd);
      case "rally": for (const b of byId([cmd.id])) if (b.kind === "building") b.rally = [cmd.x, cmd.y]; return;
      case "export": player(cmd.owner).exportRaw = !!cmd.on; return;
      case "attack": return doAttack(cmd);
      case "attackmove": return doMove({ ...cmd, attackmove: true });
      case "capture": return doCapture(cmd);
      case "board": return doBoard(cmd);
      case "unload": return doUnload(cmd);
      case "sell": return doSell(cmd);
      case "repair":
        for (const b of byId(cmd.ids || [cmd.id])) {
          if (b.kind !== "building" || (cmd.owner != null && b.owner !== cmd.owner)) continue;
          const on = cmd.on == null ? !b.repairing : !!cmd.on;
          b.repairing = on && b.hp < b.maxHp;
          if (b.repairing) events.push({ type: "repairing", id: b.id, owner: b.owner, x: b.x, y: b.y });
        }
        return;
      case "surge": return doSurge(cmd);
      case "autopilot": player(cmd.owner).autopilot = !!cmd.on; return;
      case "assault":
        for (const e of byId(cmd.ids)) {
          if (e.kind === "building" || e.job || !(e.weapon || e.capture)) continue;
          e.assault = true;
          e.assaultTarget = 0;
        }
        return;
      case "lock": {
        const P = player(cmd.owner);
        P.locked = !!cmd.on;
        if (P.locked) for (const c of CATEGORIES) { P.queues[c] = null; P.backlog[c] = []; }
        return;
      }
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
    if (tick % TICK_HZ === 0) brownout();
  }
  /** A brownout wears a base down: once a second, while a player is short of power, every building that draws power
   *  loses economy.brownout_damage of its full health times the shortage (1 - ratio), never below brownout_floor of it.
   *  No attack alarm and no one's kill: just wear. A "brownout" event lets the renderer spark the worst-hit. */
  function brownout() {
    const k = eco.brownout_damage || 0;
    if (!(k > 0)) return;
    for (const e of entities) {
      if (e.kind !== "building" || e.hp <= 0) continue;
      const P = player(e.owner), use = tech.buildings[e.type]?.power || 0;
      if (use >= 0 || P.power.ratio >= 1) continue;
      const floor = e.maxHp * (eco.brownout_floor ?? 0.25);
      if (e.hp <= floor) continue;
      e.hp = Math.max(floor, e.hp - e.maxHp * k * (1 - P.power.ratio));
      events.push({ type: "brownout", id: e.id, owner: e.owner, x: e.x, y: e.y });
    }
  }

  const researchMult = (P, key) => P.researched.reduce((m, r) => m * (tech.research[r]?.effect?.[key] || 1), 1);

  function produce(P) {
    for (const category of CATEGORIES) {
      startNext(P, category);
      const q = P.queues[category];
      if (!q || q.ready) continue;
      if (category !== "research" && category !== "buildings" && category !== "defences") {
        if (!producerOf(P.id, category)) continue; // units need their factory standing
      }
      q.progress = Math.min(1, q.progress + (DT / q.time) * P.power.factor);
      if (q.progress < 1) continue;
      // At the unit cap a finished unit waits in the factory until there is room (C&C style); it says so once.
      if ((category === "infantry" || category === "vehicles" || category === "beasts") && atCap(P.id)) {
        if (!q.capped) { q.capped = true; events.push({ type: "unit-cap", owner: P.id, cap: eco.unit_cap }); }
        continue;
      }
      if (category === "research") {
        P.researched.push(q.item);
        P.queues.research = null;
      } else if (category === "infantry" || category === "vehicles" || category === "beasts") {
        const prod = producerOf(P.id, category);
        const [x, y] = exitPoint(prod);
        const u = spawnUnit({ type: q.item, owner: P.id, x, y, dir: Math.PI / 2 });
        if (prod.rally && !u.job) { routeTo(u, prod.rally[0], prod.rally[1]); u.guard = [...prod.rally]; }
        events.push({ type: "unit", id: u.id, owner: P.id, item: q.item });
        P.queues[category] = null;
      } else if (!q.ready) { q.ready = true; events.push({ type: "ready", owner: P.id, item: q.item }); } // a building waits to be placed
    }
  }

  /** Ore running out is never silent: the last cell of a field (none left within FIELD_R cells) says "depleted", and
   *  a harvester with nowhere left to dig says so (each at most every 30 s per player). */
  const FIELD_R = 4;
  function fieldCheck(e, c) {
    const [x, y] = grid.center(c);
    for (let dy = -FIELD_R; dy <= FIELD_R; dy++) for (let dx = -FIELD_R; dx <= FIELD_R; dx++) {
      const k = grid.cellAt(x + dx, y + dy);
      if (k >= 0 && ore.amount[k] > 0) return;
    }
    const P = player(e.owner);
    if (tick - (P.oreSaidAt ?? -1e9) < 30 * TICK_HZ) return;
    P.oreSaidAt = tick;
    events.push({ type: "ore-depleted", owner: e.owner, x, y });
  }
  function noOre(e) {
    const P = player(e.owner);
    if (tick - (P.noOreSaidAt ?? -1e9) < 30 * TICK_HZ) return;
    P.noOreSaidAt = tick;
    events.push({ type: "no-ore", owner: e.owner, x: e.x, y: e.y });
  }

  /** No dead ends: a player with an ore processor (or, commanding the Deep Seam, an export terminal), no haul crawler (none on order either) and too little money to buy
   * one gets a free crawler from that processor after `economy.free_crawler_after` seconds. */
  function lifeline(P) {
    const wait = eco.free_crawler_after || 0;
    if (!(wait > 0)) return;
    // The Deep Seam's export terminal counts too, for a human commander (enemy AIs keep their fixed budgets).
    const proc = entities.find((e) => e.kind === "building" && e.owner === P.id && tech.buildings[e.type]?.refinery
      && (!tech.buildings[e.type].export_only || P.human) && tech.buildings[e.type].free_unit);
    const type = proc && tech.buildings[proc.type].free_unit;
    const onOrder = type && (Object.values(P.queues).some((q) => q?.item === type) || Object.values(P.backlog).some((l) => l.includes(type)));
    const stuck = type && !onOrder && P.credits < (tech.units[type]?.cost ?? 0)
      && !entities.some((e) => e.owner === P.id && e.type === type);
    if (!stuck) { P.dry = 0; return; }
    P.dry = (P.dry || 0) + DT;
    if (P.dry < wait) return;
    P.dry = 0;
    const [ex, ey] = exitPoint(proc);
    const u = spawnUnit({ type, owner: P.id, x: ex, y: ey, dir: Math.PI / 2 });
    events.push({ type: "unit", id: u.id, owner: P.id, item: type, free: true });
  }

  function refine(P) {
    const procs = entities.filter((e) => e.kind === "building" && e.owner === P.id && tech.buildings[e.type]?.refinery
      && !tech.buildings[e.type].export_only).length;
    if (procs && P.stock > 0) {
      const amt = Math.min(P.stock, eco.refine_per_second * procs * DT * P.power.factor * researchMult(P, "refine_rate"));
      P.stock -= amt;
      const tier = ownsRole(P.id, "fab") ? eco.tiers.manufactured : eco.tiers.refined;
      P.credits += amt * eco.ore_value * tier;
      P.earned += amt * eco.ore_value * tier;
    }
    lifeline(P);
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
      if (b.kind !== "building" || b.owner !== e.owner || !tech.buildings[b.type]?.refinery) continue;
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
    // Stuck: two crawlers can jam each other at a dock or on a narrow ore seam, both "moving" for ever. After 20 s
    // on the way, give up the drive; the state below then re-plans (mine here, seek again, or try the dock again).
    if (J.state !== J.last) { J.last = J.state; J.since = tick; }
    if ((J.state === "goto" || J.state === "docking") && e.moving && tick - J.since > 20 * TICK_HZ) {
      e.moving = false;
      e.path = null;
      J.since = tick;
    }
    switch (J.state) {
      case "idle":
        // Back to work from where a move order left it (Stop parks it for good).
        if (J.resume && !e.moving) { J.resume = false; J.near = [e.x, e.y]; J.state = J.load >= eco.truck_capacity ? "return" : "seek"; }
        return;
      case "seek": {
        if (J.load >= eco.truck_capacity) { J.state = "return"; return; }
        const [sx, sy] = J.near || [e.x, e.y];
        const c = nearestOre(sx, sy);
        J.near = null;
        if (c < 0) { J.state = J.load > 0 ? "return" : "idle"; noOre(e); return; }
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
        if (ore.amount[c] <= 1e-6) { ore.amount[c] = 0; ore.kind[c] = 0; fieldCheck(e, c); }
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
        J.state = Math.hypot(e.x - dx, e.y - dy) < 1.2 ? "unload" : "return";
        return;
      }
      case "unload": {
        const amt = Math.min(eco.unload_per_second * DT, J.load);
        J.load -= amt;
        const terminal = entities.find((b) => b.id === J.proc);
        if (P.exportRaw || tech.buildings[terminal?.type]?.export_only) {
          P.credits += amt * eco.ore_value * eco.tiers.raw * (1 + (P.retainer || 0));
          P.earned += amt * eco.ore_value * eco.tiers.raw; // the ore's own value: missions count what was shipped
        } else P.stock += amt;
        if (J.load <= 1e-6) { J.load = 0; J.state = "seek"; }
        return;
      }
      default:
    }
  }

  // --- combat --------------------------------------------------------------------------------------------------------

  /** Distance from e to the nearest point of t (a building's footprint, or a unit's edge). */
  function reach(e, t) {
    if (t.kind === "building") {
      const x0 = grid.ox + t.cx, y0 = grid.oy + t.cy;
      const dx = Math.max(x0 - e.x, 0, e.x - (x0 + t.w)), dy = Math.max(y0 - e.y, 0, e.y - (y0 + t.h));
      return Math.hypot(dx, dy);
    }
    return Math.max(0, Math.hypot(t.x - e.x, t.y - e.y) - t.radius);
  }
  const seen = (owner, t) => {
    const c = grid.cellAt(t.x, t.y);
    return c >= 0 && fogFor(owner).visible[c] === 1;
  };
  const byIdMap = () => new Map(entities.map((e) => [e.id, e]));

  /** The nearest visible enemy within `range` of e (ties by id), or null. Turrets ignore what they can barely hurt. */
  /** The nearest visible enemy within range. unitsOnly: skip buildings that can't shoot back (idle units leave
   *  them alone, as in Red Alert, so a lobbyist's capture target isn't shot down by its own escort). */
  function nearestEnemy(e, range, unitsOnly = false) {
    let best = null, bd = Infinity;
    for (const t of entities) {
      if (ofTeam(t.owner, e.owner) || t.hp <= 0 || !seen(e.owner, t)) continue;
      if (unitsOnly && t.kind === "building" && !t.weapon) continue;
      if (t.kind === "building" && tech.buildings[t.type]?.mine) continue; // mines bob under the surface: nobody aims at them
      if (e.kind === "building" && (e.weapon.vs[t.armour] ?? 1) < 0.3 && t.armour !== "drone") continue;
      const d = reach(e, t);
      if (d <= range && (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && t.id < best.id))) { bd = d; best = t; }
    }
    return best;
  }

  function fight(e, ents) {
    const w = e.weapon;
    if (!w) return;
    if (e.cooldown > 0) e.cooldown -= DT * (player(e.owner).surge > 0 ? SURGE_BOOST : 1);
    if (e.kind === "building" && !e.powered) { e.target = 0; return; } // no power, no turret
    let t = e.target ? ents.get(e.target) : null;
    if (t && (t.hp <= 0 || ofTeam(t.owner, e.owner))) t = null;
    const order = e.order;
    // Acquire: buildings and units on the move look within range; idle units and attack-movers within sight.
    if (!t && (tick + e.id) % SCAN_EVERY === 0) {
      const look = e.kind === "building" || order?.type === "move" ? w.range : order?.type === "capture" ? 0 : Math.max(w.range, e.sight);
      // Idle units and units on a plain move fire only at enemy units and defences; attack-move takes everything on.
      t = look > 0 ? nearestEnemy(e, look, e.kind !== "building" && order?.type !== "attackmove") : null;
    }
    e.target = t ? t.id : 0;
    if (!t) {
      if (order?.type === "attack") e.order = null;
      if (order?.type === "chase") { e.order = null; routeTo(e, e.guard[0], e.guard[1]); }
      return;
    }
    const d = reach(e, t);
    if (d <= w.range) {
      if (e.kind !== "building" && order?.type !== "move") { e.moving = false; e.path = null; } // stand and fire (move orders fire on the go)
      e.dir = Math.atan2(t.y - e.y, t.x - e.x);
      if (e.cooldown <= 0) {
        e.cooldown = 1 / w.rof;
        const sp = PROJECTILE_SPEED[w.projectile] || 20;
        projectiles.push({ owner: e.owner, from: e.id, target: t.id, x: e.x, y: e.y, tx: t.x, ty: t.y, speed: sp, w, kind: w.projectile });
        events.push({ type: "shot", id: e.id, target: t.id, kind: w.projectile, x: e.x, y: e.y, tx: t.x, ty: t.y });
      }
      return;
    }
    // Out of range: units chase (an attack order always; an idle unit within its leash), buildings wait.
    if (e.kind === "building" || order?.type === "move" || e.job) { if (order?.type !== "attack") e.target = 0; return; }
    const far = Math.hypot(t.x - e.guard[0], t.y - e.guard[1]);
    if (order?.type !== "attack" && far > LEASH) {
      e.target = 0;
      e.order = order?.type === "attackmove" ? order : null;
      routeTo(e, order?.type === "attackmove" ? order.x : e.guard[0], order?.type === "attackmove" ? order.y : e.guard[1]);
      return;
    }
    if (order?.type !== "attack" && order?.type !== "attackmove") e.order = { type: "chase" };
    if (!e.moving || (e.repath = (e.repath || 0) - 1) <= 0) {
      e.repath = 20;
      routeTo(e, t.x, t.y);
    }
  }

  function damage(t, amount, src) {
    if (t.hp <= 0) return;
    t.hp -= amount;
    const P = player(src.owner);
    if (P.faction === "collective" && P.surge <= 0) P.vibe = Math.min(100, P.vibe + amount * VIBE_PER_DAMAGE);
    events.push({ type: "hit", id: t.id, owner: t.owner, amount, x: t.x, y: t.y, kind: src.kind });
    if (t.kind === "building") events.push({ type: "attacked", owner: t.owner, id: t.id, x: t.x, y: t.y });
    // Return fire: an idle unit hit by something it can shoot answers it.
    const from = entities.find((e) => e.id === src.from);
    if (from && t.weapon && t.kind !== "building" && !t.target && !t.moving && !ofTeam(from.owner, t.owner)) t.target = from.id;
    if (t.hp <= 0) {
      events.push({ type: "death", id: t.id, owner: t.owner, item: t.type, kind: t.kind, x: t.x, y: t.y, w: t.w, h: t.h, cx: t.cx, cy: t.cy, by: src.owner, crushed: src.kind === "crush" || undefined });
      player(src.owner).kills++;
      player(t.owner).losses++;
    }
  }

  function flyProjectiles(ents) {
    for (let k = projectiles.length - 1; k >= 0; k--) {
      const p = projectiles[k];
      const t = ents.get(p.target);
      if (t && t.hp > 0) { p.tx = t.x; p.ty = t.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = p.speed * DT;
      if (d > step) { p.x += (dx / d) * step; p.y += (dy / d) * step; continue; }
      projectiles.splice(k, 1);
      const w = p.w;
      if (t && t.hp > 0) damage(t, w.damage * (w.vs[t.armour] ?? 1), p);
      if (w.splash) {
        for (const o of entities) {
          if (o === t || o.hp <= 0 || ofTeam(o.owner, p.owner) || o.flies) continue;
          if (Math.hypot(o.x - p.tx, o.y - p.ty) - (o.radius || 0) <= w.splash) damage(o, w.damage * 0.5 * (w.vs[o.armour] ?? 1), p);
        }
      }
      events.push({ type: "impact", kind: p.kind, x: p.tx, y: p.ty });
    }
  }

  function removeEntity(e) {
    const k = entities.indexOf(e);
    if (k >= 0) entities.splice(k, 1);
    if (e.kind === "building") for (const c of e.cells) {
      occupied[c] = 0; grid.cost[c] = baseCost[c];
      for (const k of Object.keys(layerBase)) layers[k].cost[c] = layerBase[k][c];
    }
    // A transport that goes down takes its passengers with it.
    for (const u of e.cargo || []) {
      events.push({ type: "death", id: u.id, owner: u.owner, item: u.type, kind: u.kind, x: e.x, y: e.y, by: e.owner });
      player(u.owner).losses++;
    }
  }

  function capture() {
    for (const e of entities) {
      if (e.order?.type !== "capture" || e.hp <= 0) continue;
      const b = entities.find((x) => x.id === e.order.target);
      if (!b || ofTeam(b.owner, e.owner)) { e.order = null; continue; }
      if (reach(e, b) > 0.75) { if (!e.moving) { const [dx, dy] = exitPoint(b); routeTo(e, dx, dy); } continue; }
      events.push({ type: "captured", id: b.id, from: b.owner, owner: e.owner, item: b.type });
      b.owner = e.owner;
      b.target = 0;
      e.hp = 0; // the lobbyist moves in
      e.captured = true;
    }
  }

  function reap() {
    for (const e of [...entities]) if (e.hp <= 0) removeEntity(e);
  }

  /** A player is out when they have no buildings and no mobile camp; the game ends when one team stands. */
  function checkResult() {
    if (result) return;
    for (const P of Object.values(players)) {
      if (P.defeated) continue;
      const alive = entities.some((e) => e.owner === P.id && ((e.kind === "building" && !tech.buildings[e.type]?.mine) || e.type === "mobile_camp"));
      // A base is what a player starts with, a mobile camp, or an HQ it builds or takes: a building captured on a
      // no-base mission is an outpost, and losing it (army still alive) is not losing the battle.
      if (alive && (P.baseChecked === undefined || entities.some((e) => e.owner === P.id
        && (e.type === "mobile_camp" || (e.kind === "building" && tech.buildings[e.type]?.role === "hq"))))) P.hadBase = true;
      else if (!alive && P.hadBase) { P.defeated = true; events.push({ type: "defeated", owner: P.id }); }
      P.baseChecked = true;
    }
    if (scenario.rules?.autoResult === false) return;
    const teams = new Set(Object.values(players).filter((P) => !P.defeated).map((P) => P.team));
    if (teams.size <= 1 && Object.values(players).some((P) => P.defeated)) {
      const [team] = [...teams];
      result = { tick, winners: Object.values(players).filter((P) => P.team === team && !P.defeated).map((P) => P.id), losers: Object.values(players).filter((P) => P.defeated).map((P) => P.id) };
      events.push({ type: "result", ...result });
    }
  }

  // --- movement ------------------------------------------------------------------------------------------------------

  function move(e) {
    if (!e.moving || !e.path) return;
    const cell = grid.cellAt(e.x, e.y);
    const terrain = layerOf(e).costAt(cell) || 1;
    const surge = player(e.owner).surge > 0 ? SURGE_BOOST : 1;
    let budget = ((e.groupSpeed || e.speed) * (e.speedMult || 1) * surge * DT) / (e.flies ? 1 : terrain);
    if (!e.flies && water[cell]) {
      budget *= types[e.type]?.swim || 1; // a shark is quicker in the sea than on its crab legs
      if (netSlow(e) < 1) { budget *= netSlow(e); e.snared = tick; } // tangled in an enemy shark net
    }
    // Jam breaker: a crowd aiming at one point shoves its members back from it every tick (separation), so none ever
    // "arrives" and they press on for ever. A unit that has not got closer to its waypoint for 1.5 s, while near it,
    // counts it as reached: the next waypoint, or at the last one, a stop (as close as the crowd allows).
    {
      const [tx, ty] = e.path[e.wp], dn = Math.hypot(tx - e.x, ty - e.y);
      if (e.stallWp !== e.wp || dn < e.stallBest - 0.02) { e.stallWp = e.wp; e.stallBest = dn; e.stallT = 0; }
      else if (++e.stallT > STALL_TICKS && dn < STALL_NEAR + (e.radius || 0.3) * 2) {
        e.stallT = 0;
        if (++e.wp >= e.path.length) { e.moving = false; e.path = null; return; }
      }
    }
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

  /** Shark nets (techtree "net": {radius, slow}): enemy units in the water within reach of one are slowed. */
  function netSlow(e) {
    let k = 1;
    for (const b of entities) {
      const n = b.kind === "building" && tech.buildings[b.type]?.net;
      if (!n || ofTeam(b.owner, e.owner) || b.hp <= 0) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) <= n.radius) k = Math.min(k, n.slow);
    }
    return k;
  }

  /** Buoy mines (techtree "mine": {trigger, damage, splash}): an enemy that comes close sets one off; it is spent. */
  function mines() {
    for (const m of entities) {
      const def = m.kind === "building" && m.hp > 0 && tech.buildings[m.type]?.mine;
      if (!def) continue;
      const hit = entities.some((e) => e.kind !== "building" && !e.flies && e.hp > 0 && !ofTeam(e.owner, m.owner)
        && Math.hypot(e.x - m.x, e.y - m.y) <= def.trigger);
      if (!hit) continue;
      events.push({ type: "impact", kind: "shell", x: m.x, y: m.y });
      events.push({ type: "mine", id: m.id, owner: m.owner, x: m.x, y: m.y });
      for (const e of [...entities]) {
        if (e.kind === "building" || e.flies || e.hp <= 0 || ofTeam(e.owner, m.owner)) continue;
        if (Math.hypot(e.x - m.x, e.y - m.y) <= def.splash) damage(e, def.damage * (def.vs?.[e.armour] ?? 1), { owner: m.owner, kind: "shell", from: m.id });
      }
      m.hp = 0;
      events.push({ type: "death", id: m.id, owner: m.owner, item: m.type, kind: "building", x: m.x, y: m.y, w: m.w, h: m.h, cx: m.cx, cy: m.cy, by: m.owner });
    }
  }

  // --- transports (the Bilge Barge) ------------------------------------------------------------------------------------
  // units.json "transport": {capacity}. A foot unit (or a small beast) ordered aboard walks to the barge and leaves the
  // map: it rides in barge.cargo, out of every list, until an unload puts it on the nearest dry land.
  const boards = (e) => e.kind === "infantry";
  function doBoard(cmd) {
    const barge = byId([cmd.target])[0];
    if (!barge || !types[barge.type]?.transport) return;
    for (const e of byId(cmd.ids)) {
      if (!boards(e) || e.owner !== barge.owner) continue;
      e.order = { type: "board", target: barge.id };
      e.target = 0;
      routeTo(e, barge.x, barge.y);
    }
  }
  function boardStep() {
    for (const e of [...entities]) {
      if (e.order?.type !== "board" || e.hp <= 0) continue;
      const barge = entities.find((x) => x.id === e.order.target);
      const cap = barge && types[barge.type]?.transport?.capacity;
      if (!barge || barge.hp <= 0 || (barge.cargo?.length || 0) >= cap) { e.order = null; continue; }
      if (Math.hypot(barge.x - e.x, barge.y - e.y) > barge.radius + e.radius + 0.7) {
        if (!e.moving || (e.repath = (e.repath || 0) - 1) <= 0) { e.repath = 20; routeTo(e, barge.x, barge.y); }
        continue;
      }
      (barge.cargo ||= []).push(e);
      e.order = null; e.path = null; e.moving = false; e.target = 0;
      entities.splice(entities.indexOf(e), 1);
      events.push({ type: "board", id: e.id, into: barge.id, owner: e.owner, x: e.x, y: e.y });
    }
  }
  /** Put a unit aboard a transport directly (scenarios and missions load barges this way). */
  function stow(barge, e) {
    const k = entities.indexOf(e);
    if (k >= 0) entities.splice(k, 1);
    Object.assign(e, { order: null, path: null, moving: false, target: 0 });
    (barge.cargo ||= []).push(e);
  }
    function doUnload(cmd) {
    for (const barge of byId(cmd.ids || [cmd.id])) {
      if (!barge.cargo?.length) continue;
      const shore = grid.nearestPassable(grid.cellAt(barge.x, barge.y), 6);
      if (shore < 0) { events.push({ type: "unload-failed", id: barge.id, owner: barge.owner }); continue; } // out at sea
      const slots = slotsAround(shore, barge.cargo.length);
      barge.cargo.forEach((u, k) => {
        const [x, y] = grid.center(slots[Math.min(k, slots.length - 1)]);
        Object.assign(u, { x, y, px: x, py: y, guard: [x, y], order: null, moving: false, path: null });
        entities.push(u);
      });
      events.push({ type: "unload", id: barge.id, owner: barge.owner, n: barge.cargo.length, x: barge.x, y: barge.y });
      barge.cargo = [];
    }
  }

  // Crushing: a big vehicle (units.json "crush") that drives over an enemy foot soldier squashes it, C&C style.
  const crushes = (v, t) => t.kind === "infantry" && v.moving && types[v.type]?.crush && !ofTeam(t.owner, v.owner);
  function crush() {
    for (const v of entities) {
      if (!v.moving || v.hp <= 0 || !types[v.type]?.crush) continue;
      for (const t of entities) {
        if (t.kind !== "infantry" || t.hp <= 0 || ofTeam(t.owner, v.owner)) continue;
        const r = (v.radius + t.radius) * 0.7;
        if (Math.abs(t.x - v.x) > r || Math.abs(t.y - v.y) > r || Math.hypot(t.x - v.x, t.y - v.y) > r) continue;
        events.push({ type: "crush", id: t.id, by: v.id, owner: t.owner, x: t.x, y: t.y });
        damage(t, t.hp, { owner: v.owner, kind: "crush", from: v.id });
      }
    }
  }

  // Separation: overlapping units push apart (moving units push harder), never into a blocked cell.
  function separate() {
    const B = new Map();
    const units = entities.filter((e) => e.kind !== "building" && !e.flies);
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
            if (a.job && b.job) continue; // harvesters pass through each other, so two never jam a one-cell lane
            if (crushes(a, b) || crushes(b, a)) continue; // a big vehicle doesn't nudge enemy foot soldiers aside: it drives over them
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
  // Weather (scenario.weather = {storms: [[from s, for s], ...], sight}): in a storm everyone sees `sight` × as far
  // (never under 2 km). Deterministic: the storms come at fixed times. Events: {type: "storm", on}.
  const weather = scenario?.weather || null;
  let storm = false;
  const stormNow = () => !!weather?.storms?.some(([a, d]) => tick >= a * TICK_HZ && tick < (a + d) * TICK_HZ);
  function updateFog() {
    const s = stormNow();
    if (s !== storm) { storm = s; events.push({ type: "storm", on: s }); }
    for (const o of Object.keys(fog)) fog[o].visible.fill(0);
    for (const e of entities) {
      const f = fogFor(e.owner);
      const cx = Math.floor(e.x - grid.ox), cy = Math.floor(e.y - grid.oy);
      for (const [dx, dy] of disk(storm ? Math.max(2, Math.round(e.sight * (weather.sight ?? 0.5))) : e.sight)) {
        const x = cx + dx, y = cy + dy;
        if (!grid.inBounds(x, y)) continue;
        const c = y * grid.W + x;
        f.visible[c] = 1;
        f.explored[c] = 1;
      }
    }
    // An ally that shares its sight (players[k].shareSight): its teammates see what it sees.
    for (const A of Object.values(players)) {
      if (!A.shareSight) continue;
      const fa = fogFor(A.id);
      for (const B2 of Object.values(players)) {
        if (B2.id === A.id || B2.team !== A.team) continue;
        const fb = fogFor(B2.id);
        for (let c = 0; c < fa.visible.length; c++) if (fa.visible[c]) { fb.visible[c] = 1; fb.explored[c] = 1; }
      }
    }
    fogVersion++;
  }
  updatePower();
  updateFog();

  // --- tick ----------------------------------------------------------------------------------------------------------

  // Stranded units (scenario unit "joins": player id): when one of that player's units comes within JOIN_KM, they join.
  const JOIN_KM = 3.5;
  function joinUp() {
    for (const e of entities) {
      if (e.joins == null || e.hp <= 0) continue;
      const who = e.joins;
      if (!entities.some((f) => f.owner === who && f.joins == null && f.hp > 0 && f.kind !== "building" && Math.hypot(f.x - e.x, f.y - e.y) < JOIN_KM)) continue;
      const g = e.group;
      for (const m of entities) if (m.joins === who && m.hp > 0 && (m === e || (g && m.group === g) || Math.hypot(m.x - e.x, m.y - e.y) < JOIN_KM)) {
        m.owner = who; delete m.joins; m.guard = [m.x, m.y]; m.order = null; m.target = 0;
      }
      events.push({ type: "joined", owner: who, id: e.id, x: e.x, y: e.y, group: g || null });
    }
  }

  function step() {
    tick++;
    events = [];
    for (const e of entities) { e.px = e.x; e.py = e.y; }
    for (const c of controllers) c(api);
    const cmds = queue.get(tick);
    if (cmds) {
      queue.delete(tick);
      for (const c of cmds) apply(c);
    }
    // Armies on assault plan every half second (their orders apply next tick).
    if (tick % ASSAULT_EVERY === 5) {
      const on = [...new Set(entities.filter((e) => e.assault).map((e) => e.owner))].sort((a, b) => a - b);
      for (const o of on) assaultStep(api, o);
    }
    updatePower();
    for (const P of Object.values(players)) { produce(P); refine(P); }
    for (const e of entities) if (e.job) harvest(e);
    const ents = byIdMap();
    for (const e of entities) fight(e, ents);
    flyProjectiles(ents);
    capture();
    boardStep();
    mines();
    repairStep();
    reap();
    // Arrived: a unit on a plain move or attack-move takes up its new post there.
    for (const e of entities) {
      if (!e.moving && (e.order?.type === "move" || e.order?.type === "attackmove") && !e.target) { e.guard = [e.x, e.y]; e.order = null; }
    }
    if (tick % 10 === 0) joinUp();
    for (const e of entities) move(e);
    crush();
    separate();
    for (const P of Object.values(players)) if (P.surge > 0) P.surge--;
    if (tick % FOG_EVERY === 0) updateFog();
    if (tick % 20 === 0) checkResult();
  }

  /** FNV-1a over tick, every entity's id and position (to 1 m) and every player's credits and stock. */
  function hash() {
    let h = 0x811c9dc5;
    const mix = (v) => {
      h ^= v & 0xffff; h = Math.imul(h, 0x01000193);
      h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 0x01000193);
    };
    mix(tick);
    for (const e of entities) { mix(e.id); mix(Math.round(e.x * 1000)); mix(Math.round(e.y * 1000)); mix(Math.round(e.hp * 10)); }
    for (const P of Object.values(players)) { mix(Math.round(P.credits)); mix(Math.round(P.stock)); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  const api = {
    grid, entities, fog, types, tech, eco, players, ore, projectiles, issue, step, hash, rng, canPlace, options, prereqsMet,
    water, modeOf, stow,
    spawn: spawnUnit, spawnBuilding, player, exitPoint, reach, ownsRole, producerOf, ofTeam, nearestOre, unitCount,
    occupiedAt: (c) => occupied[c],
    /** A storm is on (scenario.weather): sight is cut. */
    get storm() { return storm; },
    /** End the battle now (a mission's win or loss); the first result stands. */
    end(r) {
      if (result) return;
      result = { tick, winners: [], losers: [], ...r };
      events.push({ type: "result", ...result });
    },
    event: (ev) => events.push(ev),
    damage: (t, amount, src) => damage(t, amount, src),
    addController: (fn) => controllers.push(fn),
    get tick() { return tick; },
    get fogVersion() { return fogVersion; },
    get events() { return events; },
    get result() { return result; },
    pending: () => [...queue.values()].flat(),
  };
  return api;
}
