// Missions (M5): objectives, the Carbonite Mythic Core countdown and the ending, as a sim controller. Like the AI it reads only
// sim state and acts through the sim, so a mission replays exactly (web/test/mission.test.mjs).
//
//   const m = createMission(sim, scenario.mission, {me})   then sim.addController(m.tick)
//   m.objectives  → [{id, text, done}]          m.countdown → {label, owner, left (s), total (s)} | null
//   m.phase       → "play" | "rogue" | "static" m.result    → {won, reason, ...} once the mission is over
//
// scenario.mission:
//   objectives: [{id, text, when, after?, optional?}]  `when` is a condition (below); `after` hides an objective
//               until another is done. The mission is won when every non-optional objective is done.
//   countdown:  {label, owner, seconds, onExpire: "lose" | "rogue"}  a Core coming online. "lose": the Deep Seam's
//               Core is up and the mission is lost. "rogue": the ending, below.
//   noLose:     true = losing your base does not end it (the ending scenario)
//
// Conditions (for `me` unless they name an owner):
//   {owns: {role | type, powered?, count?, owner?}}   standing buildings
//   {destroyed: {type | role, owner}}                 every such building gone (there was at least one)
//   {earned: credits} · {after: seconds} · {all: [...]} · {any: [...]}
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
      if (e.kind !== "building") continue;
      seen.add(`t:${e.type}|${e.owner}`);
      seen.add(`r:${role(e)}|${e.owner}`);
    }
  }

  function check(c) {
    if (!c) return false;
    if (c.all) return c.all.every(check);
    if (c.any) return c.any.some(check);
    if (c.after != null) return sim.tick / 20 >= c.after;
    if (c.earned != null) return sim.players[me].earned >= c.earned;
    if (c.owns) {
      const o = c.owns, owner = o.owner ?? me;
      const n = sim.entities.filter((e) => e.kind === "building" && e.owner === owner
        && (o.type ? e.type === o.type : role(e) === o.role) && (!o.powered || e.powered)).length;
      return n >= (o.count || 1);
    }
    if (c.destroyed) {
      const o = c.destroyed;
      const key = o.type ? `t:${o.type}|${o.owner}` : `r:${o.role}|${o.owner}`;
      if (!seen.has(key)) return false;
      return !sim.entities.some((e) => e.kind === "building" && e.owner === o.owner && (o.type ? e.type === o.type : role(e) === o.role));
    }
    return false;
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
        finish({ won: false, ending: true, reason: "The Core came online. It belongs to no one." });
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

  function tick() {
    if (result) return;
    if (phase === "rogue") return stepRogue();
    if (sim.tick % CHECK_EVERY === 0) {
      note();
      for (const o of objectives) {
        if (o.done || (o.after && !objectives.find((p) => p.id === o.after)?.done)) continue;
        if (check(o.when)) {
          o.done = true;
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
    get result() { return result; },
    check,
  };
}
