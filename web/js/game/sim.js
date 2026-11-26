// The battle simulation: a fixed 20 ticks a second, seeded random numbers, an entity list and a command queue. No DOM,
// no wall clock, no Math.random: a scenario plus a recorded command list replays to the same state, in the browser
// or in Node (web/test/sim.test.mjs).
//
//   const sim = createSim({map, unitTypes, scenario, seed})
//   sim.issue({type: "move", ids, x, y})   queue a command for the next tick (returns it with its tick stamped)
//   sim.step()                              advance one tick (DT seconds)
//   sim.entities                            [{id, type, owner, x, y, px, py, dir, ...}] in id order
//   sim.fog[owner] = {explored, visible}    Uint8Array per cell
//   sim.hash()                              a checksum of the state (for replay tests)
//
// Commands: {type: "move", ids, x, y} (map km; a group moves to slots around the point, at its slowest unit's speed),
// {type: "stop", ids}.
import { createGrid } from "./grid.js";
import { findPath, smoothPath } from "./path.js";
import { mulberry32 } from "./rng.js";

export const TICK_HZ = 20;
export const DT = 1 / TICK_HZ;
const FOG_EVERY = 4; // ticks between visibility updates (5 a second)
const ARRIVE = 0.05; // km: close enough to a waypoint

export function createSim({ map, unitTypes, scenario, seed = 1 }) {
  const grid = map.passable ? map : createGrid(map);
  const rng = mulberry32(seed);
  const types = unitTypes.types || unitTypes;
  const entities = [];
  let nextId = 1;
  let tick = 0;
  const queue = new Map(); // tick → [command]
  const owners = new Set();

  function spawn({ type, owner, x, y, dir = 0 }) {
    const t = types[type];
    if (!t) throw new Error(`unknown unit type "${type}"`);
    const e = {
      id: nextId++, type, owner, x, y, px: x, py: y, dir, kind: t.kind, speed: t.speed, radius: t.radius, sight: t.sight,
      path: null, wp: 0, groupSpeed: 0, moving: false,
    };
    entities.push(e);
    owners.add(owner);
    return e;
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
      spawn({ type: u.type, owner: u.owner, x, y, dir: u.dir || 0 });
    }
  }

  const fog = {};
  const fogFor = (owner) => (fog[owner] ??= { explored: new Uint8Array(grid.size), visible: new Uint8Array(grid.size) });
  for (const o of owners) fogFor(o);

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

  function doMove(cmd) {
    const units = byId(cmd.ids).filter((e) => e.speed > 0);
    if (!units.length) return;
    const target = grid.nearestPassable(grid.cellAt(cmd.x, cmd.y));
    if (target < 0) return;
    const groupSpeed = units.length > 1 ? Math.min(...units.map((e) => e.speed)) : 0;
    // Infantry pack two to a cell; vehicles one.
    const need = units.reduce((a, e) => a + (e.kind === "infantry" ? 0.5 : 1), 0);
    const slots = slotsAround(target, Math.ceil(need) + 1);
    // Greedy assignment: the unit nearest each slot (slots in order from the target outwards) takes it.
    const free = [...units];
    const plan = [];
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
      plan.push([e, slot, tx, ty]);
    }
    for (const [e, slot, tx, ty] of plan) {
      const from = grid.nearestPassable(grid.cellAt(e.x, e.y));
      const cells = smoothPath(grid, findPath(grid, from, slot));
      if (!cells) { e.path = null; e.moving = false; continue; }
      const pts = cells.slice(1).map((c) => grid.center(c));
      if (pts.length) pts[pts.length - 1] = [tx, ty];
      else pts.push([tx, ty]);
      e.path = pts;
      e.wp = 0;
      e.groupSpeed = groupSpeed;
      e.moving = true;
    }
  }

  function apply(cmd) {
    if (cmd.type === "move") doMove(cmd);
    else if (cmd.type === "stop") for (const e of byId(cmd.ids)) { e.path = null; e.moving = false; }
  }

  // --- movement ------------------------------------------------------------------------------------------------------

  function move(e) {
    if (!e.moving || !e.path) return;
    const terrain = grid.costAt(grid.cellAt(e.x, e.y)) || 1;
    let budget = ((e.groupSpeed || e.speed) * DT) / terrain;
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
    const key = (x, y) => (Math.floor(x / 2) * 65536 + Math.floor(y / 2));
    for (const e of entities) {
      const k = key(e.x, e.y);
      if (!B.has(k)) B.set(k, []);
      B.get(k).push(e);
    }
    for (const a of entities) {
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
  let fogVersion = 0;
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
    for (const e of entities) move(e);
    separate();
    if (tick % FOG_EVERY === 0) updateFog();
  }

  /** FNV-1a over tick and every entity's id and position (to 1 m). */
  function hash() {
    let h = 0x811c9dc5;
    const mix = (v) => {
      h ^= v & 0xffff; h = Math.imul(h, 0x01000193);
      h ^= (v >>> 16) & 0xffff; h = Math.imul(h, 0x01000193);
    };
    mix(tick);
    for (const e of entities) { mix(e.id); mix(Math.round(e.x * 1000)); mix(Math.round(e.y * 1000)); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  return {
    grid, entities, fog, types, issue, step, hash, spawn, rng,
    get tick() { return tick; },
    get fogVersion() { return fogVersion; },
    pending: () => [...queue.values()].flat(),
  };
}
