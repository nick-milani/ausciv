// Missions (M5): objectives, the AI Core countdown and the ending, as a sim controller. Like the AI it reads only
// sim state and acts through the sim, so a mission replays exactly (web/test/mission.test.mjs).
//
//   const m = createMission(sim, scenario.mission, {me})   then sim.addController(m.tick)
//   m.objectives  → [{id, text, done}]          m.countdown → {label, owner, left (s), total (s)} | null
//   m.phase       → "play" | "rogue" | "static" m.result    → {won, reason, ...} once the mission is over
//
// scenario.mission:
//   objectives: [{id, text, when, after?, optional?}]  `when` is a condition (below); `after` hides an objective
//               until another is done. The mission is won when every non-optional objective is done.
//   countdown:  {label, owner, seconds, onExpire: "lose" | "rogue" | "win" | "none"}  a Core coming online. "lose": the
//               Deep Seam's Core is up and the mission is lost. "rogue": the ending, below. "win": you held out (dawn
//               at Portland). "none": it only shows the time (an objective can test {after}).
//   noLose:     true = losing your base does not end it (the ending scenario)
//   loseWhen:   a condition that loses the mission (loseWhenText says why)
//   landings:   waves from the sea (Portland), each [{at (s), owner, from: [cell], to: [cell], say?, orders?,
//               barges: [[unit types aboard], ...], swimmers: [[type, n]], flyers: [[type, n]], ships: [[type, n]]}].
//               Everything appears at `from` (out at sea). Barges sail to `to`, beach and unload; swimmers and flyers
//               attack-move there; ships sail to the water nearest it and stay. With orders "assault" (the default) all
//               of it goes on assault once ashore; with "none" it waits for its owner (reinforcements for a player).
//   reinforcements: {first, every (s), from: [cell], units: [[type, n]], waves?}  troops for `me` (the prologue: no
//               base to build): `first` s after the player has command, then every `every` s (up to `waves` waves), a
//               squad appears at `from` and goes straight on assault. sim.events gets {type: "reinforcements", owner,
//               x, y, n}.
//
// Conditions (for `me` unless they name an owner):
//   {owns: {role | type, powered?, count?, owner?, at?: [cx, cy], r?}}   standing buildings (inside the circle when at)
//   {destroyed: {type | role, owner}}                 every such building or unit gone (there was at least one)
//   {army: {owner?, below: n}}                        fewer than n units left (passengers in transports count)
//   {earned: credits} · {after: seconds} · {all: [...]} · {any: [...]}
//   {hold: {when: condition, seconds}}                `when` true without a break for that long (a break resets it)
//   {reach: {at: [cx, cy], r?, owner?}}               any unit of the player's inside the circle
//   {group: {name, count?, at?: [cx, cy], r?, owner?}}  at least `count` (1) living units of a scenario unit group
//                                                     (unit "group"), all of them inside the circle when `at` is set
//   {not: condition}
// robots: {unit, ally, grant, hq?}: the player's `unit`s join the allied AI player `ally` (see stepRobots).
// rogueWhen: a condition that brings the Core online at once (the ending), before its countdown runs out.
// reinforcements: [{at (s) | after: objective id (+ delay s) | when: condition, owner, cell: [cx, cy], units: [[type, n], ...],
//                   group?, say?, attack? (attack-move at the player's nearest building, or unit)}]
//               spawn at a map edge or a road end; event {type: "reinforcements", owner, x, y, say}.
//
// The ending ("rogue"): the Core comes online, every build queue stops taking orders, and it turns on everyone: the
// rival factions first, then your base, nearest first, then itself; then the map goes to static.
// Events added to sim.events: {type: "objective", id, text}, {type: "core-online"}, {type: "zap", x, y, tx, ty},
// {type: "static"}.

export const CORE_OWNER = 9; // the rogue Core, as a player of its own (kills are its, not yours)
const CHECK_EVERY = 10;

export function createMission(sim, def = {}, { me = 0 } = {}) {
  const objectives = (def.objectives || []).map((o) => ({ ...o, done: false }));
  const seen = new Set(); // "type|owner" and "role|owner" of every building seen standing, for {destroyed}
  let countdown = def.countdown ? { ...def.countdown, total: def.countdown.seconds, endsAt: def.countdown.seconds * 20 } : null;
  let phase = "play";
  let result = null;
  let rogue = null; // {k, next, staticAt}

  const role = (e) => sim.tech.buildings[e.type]?.role;
  function note() {
    for (const e of sim.entities) {
      seen.add(`t:${e.type}|${e.owner}`);
      if (e.kind === "building") seen.add(`r:${role(e)}|${e.owner}`);
    }
  }

  const holds = new Map(); // {hold} condition → the tick it started being true
  function check(c) {
    if (!c) return false;
    if (c.all) return c.all.every(check);
    if (c.any) return c.any.some(check);
    if (c.after != null) return sim.tick / 20 >= c.after;
    if (c.not) return !check(c.not);
    if (c.group) {
      const g = c.group, owner = g.owner ?? me;
      const n = sim.entities.filter((e) => e.group === g.name && e.hp > 0 && e.owner === owner
        && (!g.at || Math.hypot(e.x - (sim.grid.ox + g.at[0]), e.y - (sim.grid.oy + g.at[1])) <= (g.r ?? 4))).length;
      return n >= (g.count ?? 1);
    }
    if (c.hold) {
      if (!check(c.hold.when)) { holds.delete(c); return false; }
      if (!holds.has(c)) holds.set(c, sim.tick);
      return (sim.tick - holds.get(c)) / 20 >= c.hold.seconds;
    }
    if (c.earned != null) return sim.players[me].earned >= c.earned;
    if (c.owns) {
      const o = c.owns, owner = o.owner ?? me;
      const n = sim.entities.filter((e) => e.kind === "building" && e.owner === owner
        && (o.type ? e.type === o.type : role(e) === o.role) && (!o.powered || e.powered)
        && (!o.at || Math.hypot(e.x - (sim.grid.ox + o.at[0]), e.y - (sim.grid.oy + o.at[1])) <= (o.r ?? 6))).length;
      return n >= (o.count || 1);
    }
    if (c.destroyed) {
      const o = c.destroyed;
      const key = o.type ? `t:${o.type}|${o.owner}` : `r:${o.role}|${o.owner}`;
      if (!seen.has(key)) return false;
      return !sim.entities.some((e) => e.owner === o.owner && (o.type ? e.type === o.type : e.kind === "building" && role(e) === o.role));
    }
    if (c.reach) { // any of the player's units inside a circle: {reach: {at: [cx, cy], r?, owner?}}
      const o = c.reach, owner = o.owner ?? me;
      return sim.entities.some((e) => e.owner === owner && e.kind !== "building" && e.hp > 0
        && Math.hypot(e.x - (sim.grid.ox + o.at[0]), e.y - (sim.grid.oy + o.at[1])) <= (o.r ?? 5));
    }
    if (c.army) {
      const owner = c.army.owner ?? me;
      const n = sim.entities.reduce((a, e) => a + (e.owner === owner && e.kind !== "building" ? 1 + (e.cargo?.length || 0) : 0), 0);
      return n < c.army.below;
    }
    return false;
  }

  // --- landings from the sea -------------------------------------------------------------------------------------------
  const landings = (def.landings || []).map((w) => ({ ...w, launched: false }));
  const groups = []; // {wave, barges: [id], units: [id], stage: "sail" | "ashore", at}
  const cellXY = ([cx, cy]) => [sim.grid.ox + cx, sim.grid.oy + cy];
  function launch(w) {
    const [fx, fy] = cellXY(w.from), [tx, ty] = cellXY(w.to);
    const owner = w.owner ?? 1;
    const spot = (k) => [fx + ((k % 4) - 1.5) * 1.3, fy + Math.floor(k / 4) * 1.3];
    let k = 0;
    const g = { wave: w, barges: [], units: [], ships: [], stage: "sail", at: sim.tick };
    for (const cargo of w.barges || []) {
      const [x, y] = spot(k++);
      const b = sim.spawn({ type: "bilge_barge", owner, x, y, dir: Math.atan2(ty - y, tx - x) });
      for (const t of cargo) sim.stow(b, sim.spawn({ type: t, owner, x, y }));
      g.barges.push(b.id);
    }
    for (const [type, n] of [...(w.swimmers || []), ...(w.flyers || [])]) {
      for (let j = 0; j < n; j++) { const [x, y] = spot(k++); g.units.push(sim.spawn({ type, owner, x, y, dir: Math.atan2(ty - y, tx - x) }).id); }
    }
    for (const [type, n] of w.ships || []) {
      for (let j = 0; j < n; j++) { const [x, y] = spot(k++); g.ships.push(sim.spawn({ type, owner, x, y }).id); }
    }
    if (g.barges.length) sim.issue({ type: "move", ids: g.barges, x: tx, y: ty });
    if (g.units.length) sim.issue(w.orders === "none" ? { type: "move", ids: g.units, x: tx, y: ty } : { type: "attackmove", ids: g.units, x: tx, y: ty });
    for (const id of g.ships) sim.issue({ type: "move", ids: [id], x: tx, y: ty });
    groups.push(g);
    sim.event({ type: "landing", owner, x: fx, y: fy, tx, ty, say: w.say || null });
  }
  function stepLandings() {
    for (const w of landings) if (!w.launched && sim.tick >= (w.at || 0) * 20) { w.launched = true; launch(w); }
    for (const g of groups) {
      if (g.stage !== "sail") continue;
      const live = sim.entities.filter((e) => g.barges.includes(e.id));
      const [tx, ty] = cellXY(g.wave.to);
      // A barge that has stopped (beached, or as close as it gets) drops its ramp.
      const stopped = live.filter((b) => b.cargo?.length && !b.moving && sim.tick - g.at > 40);
      const nearLand = (b) => sim.grid.nearestPassable(sim.grid.cellAt(b.x, b.y), 4) >= 0;
      for (const b of stopped) if (!nearLand(b)) sim.issue({ type: "move", ids: [b.id], x: tx, y: ty }); // stalled out at sea: try again
      const ready = stopped.filter(nearLand);
      if (ready.length) {
        for (const b of ready) g.units.push(...b.cargo.map((u) => u.id));
        sim.issue({ type: "unload", ids: ready.map((b) => b.id) });
      }
      const sailing = live.some((b) => b.cargo?.length);
      const away = sim.entities.filter((e) => g.units.includes(e.id) && e.moving).length;
      if (!sailing && (!away || sim.tick - g.at > 20 * 90)) {
        g.stage = "ashore";
        if (g.wave.orders !== "none") {
          const ids = [...g.units, ...g.barges].filter((id) => sim.entities.some((e) => e.id === id));
          if (ids.length) sim.issue({ type: "assault", ids });
        }
      }
    }
  }

  // --- reinforcements ----------------------------------------------------------------------------------------------
  // Two shapes: an object is the prologue's steady stream; an array is a list of one-off arrivals (stepArrivals).
  const reinf = def.reinforcements && !Array.isArray(def.reinforcements) ? { ...def.reinforcements, next: null, sent: 0 } : null;
  function stepReinforcements() {
    const P = sim.players[me];
    if (!P || P.autopilot || P.defeated) return; // the cold open's autopilot plays its own army
    if (reinf.next == null) reinf.next = sim.tick + (reinf.first ?? 5) * 20;
    if (sim.tick < reinf.next || (reinf.waves && reinf.sent >= reinf.waves)) return;
    reinf.next = sim.tick + reinf.every * 20;
    reinf.sent++;
    const [fx, fy] = cellXY(reinf.from);
    const ids = [];
    let k = 0;
    for (const [type, n] of reinf.units) {
      for (let j = 0; j < n; j++, k++) {
        const x = fx + ((k % 4) - 1.5) * 1.2, y = fy + (Math.floor(k / 4) - 1) * 1.2;
        ids.push(sim.spawn({ type, owner: me, x, y }).id);
      }
    }
    if (ids.length) sim.issue({ type: "assault", ids });
    sim.event({ type: "reinforcements", owner: me, x: fx, y: fy, n: ids.length });
  }

  function finish(r) {
    if (result) return;
    result = r;
    sim.end({ winners: r.won ? [me] : [], losers: r.won ? [] : [me], mission: r });
  }

  function startRogue() {
    phase = "rogue";
    const core = sim.entities.find((e) => e.kind === "building" && role(e) === "core" && e.owner === (countdown?.owner ?? me));
    const C = sim.player(CORE_OWNER);
    C.faction = "core";
    C.team = CORE_OWNER;
    for (const P of Object.values(sim.players)) {
      if (P.id === CORE_OWNER) continue;
      P.locked = true;
      for (const k of Object.keys(P.queues)) { P.queues[k] = null; if (P.backlog) P.backlog[k] = []; }
    }
    const at = core || { x: sim.grid.ox + sim.grid.W / 2, y: sim.grid.oy + sim.grid.H / 2 };
    rogue = { k: 0, next: sim.tick + 40, core: core ? core.id : 0, x: at.x, y: at.y, staticAt: 0 };
    sim.event({ type: "core-online", x: at.x, y: at.y });
  }

  /** The next thing the Core destroys: rival factions first, then yours, nearest first; the Core itself last. */
  function nextVictim() {
    const d = (e) => (e.x - rogue.x) ** 2 + (e.y - rogue.y) ** 2;
    const live = sim.entities.filter((e) => e.hp > 0 && e.id !== rogue.core);
    const pick = (list) => list.reduce((b, e) => (!b || d(e) < d(b) - 1e-9 || (Math.abs(d(e) - d(b)) <= 1e-9 && e.id < b.id) ? e : b), null);
    return pick(live.filter((e) => !sim.ofTeam(e.owner, me))) || pick(live) || sim.entities.find((e) => e.id === rogue.core) || null;
  }

  function stepRogue() {
    if (rogue.staticAt) {
      if (sim.tick >= rogue.staticAt) {
        phase = "static";
        sim.event({ type: "static" });
        // A side's finale (def.finale) is won by getting here; the ending battle is not a win for anyone.
        finish({ won: !!def.finale, ending: true, reason: def.finaleText || "The Core came online. It belongs to no one." });
      }
      return;
    }
    if (sim.tick < rogue.next) return;
    const t = nextVictim();
    if (!t) { rogue.staticAt = sim.tick + 60; return; }
    sim.event({ type: "zap", x: rogue.x, y: rogue.y - 1, tx: t.x, ty: t.y, id: t.id });
    sim.damage(t, t.hp + 1, { owner: CORE_OWNER, kind: "beam", from: rogue.core });
    rogue.k++;
    rogue.next = sim.tick + Math.max(1, 8 - Math.floor(rogue.k / 6)); // it speeds up
  }

  const arrivals = (Array.isArray(def.reinforcements) ? def.reinforcements : []).map((r) => ({ ...r, sent: false }));
  function stepArrivals() {
    for (const r of arrivals) {
      if (r.sent) continue;
      // Due: a condition met (when), an objective done (after, plus delay seconds), or a time (at, seconds).
      const ob = r.after && objectives.find((o) => o.id === r.after);
      const due = r.when ? check(r.when) : r.after ? !!ob?.done && sim.tick >= (ob.doneAt ?? 0) + (r.delay || 0) * 20 : sim.tick >= (r.at || 0) * 20;
      if (!due) continue;
      r.sent = true;
      const [x, y] = [sim.grid.ox + r.cell[0] + 0.5, sim.grid.oy + r.cell[1] + 0.5];
      let k = 0;
      const spawned = [];
      for (const [type, n = 1] of r.units) for (let j = 0; j < n; j++, k++) {
        const e = sim.spawn({ type, owner: r.owner ?? me, x: x + (k % 4) * 0.7, y: y + Math.floor(k / 4) * 0.7 });
        if (r.group) e.group = r.group;
        spawned.push(e);
      }
      // attack: they go straight for the nearest of the player's buildings, or units if there are none (attack-move,
      // fighting whatever they meet on the way).
      if (r.attack && spawned.length) {
        const own = sim.entities.filter((e) => e.owner === me && e.hp > 0);
        const pool = own.some((e) => e.kind === "building") ? own.filter((e) => e.kind === "building") : own;
        let best = null, bd = Infinity;
        for (const e of pool) { const d = Math.hypot(e.x - x, e.y - y); if (d < bd) { bd = d; best = e; } }
        if (best) sim.issue({ type: "attackmove", owner: r.owner ?? me, ids: spawned.map((e) => e.id), x: best.x, y: best.y });
      }
      sim.event({ type: "reinforcements", owner: r.owner ?? me, x, y, say: r.say || null });
    }
  }
  // Humanoids (def.robots: {unit, ally, grant, hq}): each one the player trains joins an allied AI player, bringing it
  // `grant` credits; the first founds that ally's base (its HQ goes up beside the robot), the rest feed and fight for it.
  function stepRobots() {
    const R = def.robots;
    for (const e of sim.entities) {
      if (e.owner !== me || e.type !== R.unit || e.hp <= 0) continue;
      const A = sim.player(R.ally);
      e.owner = R.ally;
      e.order = null; e.guard = [e.x, e.y];
      A.credits += R.grant || 0;
      let founded = false;
      if (!sim.entities.some((b) => b.owner === R.ally && b.kind === "building" && role(b) === "hq")) {
        const G = sim.grid, hq = R.hq || "site_office", [w, h] = sim.tech.buildings[hq].size;
        // A little way off from the player's base, towards open ground: the nearest spot that fits, 6 to 16 cells out.
        const cx0 = Math.round(e.x - G.ox), cy0 = Math.round(e.y - G.oy);
        outer: for (let r = 6; r <= 16; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!sim.canPlace(R.ally, hq, cx0 + dx, cy0 + dy).ok) continue;
          // room around it for a base
          let room = true;
          for (const [ax, ay] of [[-4, 0], [w + 3, 0], [0, -4], [0, h + 3]]) if (!G.passable(G.cellAt(G.ox + cx0 + dx + ax + 0.5, G.oy + cy0 + dy + ay + 0.5))) room = false;
          if (!room) continue;
          sim.spawnBuilding({ type: hq, owner: R.ally, cx: cx0 + dx, cy: cy0 + dy });
          founded = true;
          break outer;
        }
      }
      sim.event({ type: "robot", owner: me, id: e.id, x: e.x, y: e.y, founded });
    }
  }
  function tick() {
    if (result) return;
    if (phase === "rogue") return stepRogue();
    if (def.robots && sim.tick % 10 === 5) stepRobots();
    if (def.rogueWhen && sim.tick % CHECK_EVERY === 0 && check(def.rogueWhen)) return startRogue();
    if (arrivals.length && sim.tick % 10 === 0) stepArrivals();
    if (landings.length) stepLandings();
    if (reinf) stepReinforcements();
    if (sim.tick % CHECK_EVERY === 0) {
      note();
      if (def.loseWhen && check(def.loseWhen)) return finish({ won: false, reason: def.loseWhenText || "The mission failed." });
      for (const o of objectives) {
        if (o.done || (o.after && !objectives.find((p) => p.id === o.after)?.done)) continue;
        if (check(o.when)) {
          o.done = true;
          o.doneAt = sim.tick;
          sim.event({ type: "objective", id: o.id, text: o.text });
        }
      }
      const needed = objectives.filter((o) => !o.optional);
      if (needed.length && needed.every((o) => o.done)) return finish({ won: true, reason: def.winText || "Objectives complete." });
      const r = sim.result;
      if (r && !def.noLose) {
        const won = r.winners.includes(me);
        return finish({ won, reason: won ? def.winText || "The enemy is beaten." : def.loseText || "Your base has fallen." });
      }
    }
    if (countdown && sim.tick >= countdown.endsAt) {
      if (countdown.onExpire === "rogue") startRogue();
      else if (countdown.onExpire === "win") finish({ won: true, reason: countdown.expireText || def.winText || "You held out." });
      else if (countdown.onExpire === "none") countdown = null;
      else finish({ won: false, reason: countdown.expireText || `${countdown.label} came online.` });
    }
  }

  return {
    tick,
    get objectives() { return objectives.filter((o) => !o.after || objectives.find((p) => p.id === o.after)?.done); },
    get countdown() {
      return countdown && phase === "play" ? { label: countdown.label, owner: countdown.owner, total: countdown.total, left: Math.max(0, (countdown.endsAt - sim.tick) / 20) } : null;
    },
    get phase() { return phase; },
    /** Seconds until the next reinforcements, or null (none, not yet counting, or all sent). */
    get reinforcementsIn() {
      return reinf && reinf.next != null && !(reinf.waves && reinf.sent >= reinf.waves) ? Math.max(0, (reinf.next - sim.tick) / 20) : null;
    },
    get result() { return result; },
    /** Where the open objectives happen, for the map and the radar: [{id, x, y (world km), r (km), label, target?}].
     *  From an objective's own "marker": {cell, r?, label?}; else from its condition: a place ("owns"/"group" with at),
     *  or the buildings it says to destroy, once the player has seen them. */
    get markers() {
      const out = [], G = sim.grid, f = sim.fog?.[me];
      const seenAt = (e) => !f || f.explored[G.cellAt(e.x, e.y)] === 1;
      const walk = (o, c) => {
        if (!c) return;
        if (c.all || c.any) return (c.all || c.any).forEach((q) => walk(o, q));
        if (c.hold) return walk(o, c.hold.when);
        const at = c.owns?.at || c.group?.at;
        if (at) out.push({ id: o.id, x: G.ox + at[0], y: G.oy + at[1], r: (c.owns || c.group).r ?? (c.owns ? 6 : 4), label: c.owns ? "Here" : "Get here" });
        if (c.destroyed) {
          const d = c.destroyed;
          for (const e of sim.entities) {
            if (e.owner !== d.owner || e.hp <= 0 || !(d.type ? e.type === d.type : e.kind === "building" && role(e) === d.role) || !seenAt(e)) continue;
            out.push({ id: o.id, x: e.x, y: e.y, r: Math.max(e.w || 1, e.h || 1) * 0.75 + 0.4, label: "Target", target: e.id });
          }
        }
      };
      for (const o of objectives) {
        if (o.done || (o.after && !objectives.find((p) => p.id === o.after)?.done)) continue;
        if (o.marker) out.push({ id: o.id, x: G.ox + o.marker.cell[0], y: G.oy + o.marker.cell[1], r: o.marker.r ?? 5, label: o.marker.label || "Here" });
        else walk(o, o.when);
      }
      return out;
    },
    check,
  };
}
