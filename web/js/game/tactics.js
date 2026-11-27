// The Attack command's brain (an army on assault): a competent, deterministic strategy that kills the deadliest
// things first, then takes the enemy base apart in a sensible order. sim.js runs assaultStep(sim, owner) every few
// ticks for each player with units on assault; it reads only sim state and acts only through sim.issue, with
// commands stamped keepAssault so they do not cancel the assault (any order the player gives does). Ties by id.
//
//   1. Threats first: armed enemy units near the army, and powered towers in reach of it. Each is worth its
//      damage per second against our army's armour mix divided by the hp it has left (kill glass cannons fast).
//   2. Each fighter takes the threat it is best against: its weapon's multiplier for the target's armour, weighted by
//      how much better it is at that than the rest of the army (flame rigs burn infantry, rockets crack armour),
//      nearer ones preferred; fire spreads once a target already has more damage coming than it has hp.
//   3. Nothing shooting back: the base, by role: defences, then power (no power, no turrets), then factories and
//      barracks, then the economy (refineries, harvesters, a Core), then labs and the rest, then the HQ.
//      Nearer wins among equals. Far targets get an attack-move (fight on the way), near ones an attack.
//   4. Lobbyists on assault capture the building the army is going for.

export const ASSAULT_EVERY = 10; // ticks between plans (half a second)
const THREAT_RADIUS = 14; // km from the army's centre: enemy units that close are threats
const TOWER_REACH = 4; // km beyond a tower's range that makes it a threat
const NEAR = 8; // km: closer than this, attack directly; further, attack-move
const OVERKILL = 1.5; // damage per second already assigned, in target hp, before fire spreads
const PRIORITY = { defence: 6, power: 5, factory: 4, barracks: 4, refinery: 3, core: 3, fab: 2, lab: 2, compute: 2, hq: 1 };

const dps = (w, armour) => (w ? w.damage * w.rof * (w.vs?.[armour] ?? 1) : 0);

/** Which units of `owner` are on assault, and what the army can see. */
function survey(sim, owner) {
  const G = sim.grid, f = sim.fog[owner];
  const army = sim.entities.filter((e) => e.owner === owner && e.assault && e.hp > 0 && e.kind !== "building");
  const seen = (t) => {
    const c = G.cellAt(t.x, t.y);
    return c >= 0 && (t.kind === "building" ? f.explored[c] : f.visible[c]) === 1;
  };
  const enemies = sim.entities.filter((t) => t.hp > 0 && !sim.ofTeam(t.owner, owner) && seen(t)
    && !(t.kind === "building" && sim.tech.buildings[t.type]?.mine)); // mines are under the surface: never a target
  return { army, enemies };
}

/** The army's threats: armed enemy units near it, and powered armed buildings that can reach it. */
export function threatsTo(sim, army, enemies) {
  if (!army.length) return [];
  const cx = army.reduce((a, e) => a + e.x, 0) / army.length, cy = army.reduce((a, e) => a + e.y, 0) / army.length;
  return enemies.filter((t) => {
    if (!t.weapon) return false;
    if (t.kind !== "building") return Math.hypot(t.x - cx, t.y - cy) <= THREAT_RADIUS || army.some((u) => sim.reach(t, u) <= t.weapon.range + 2);
    return t.powered !== false && army.some((u) => sim.reach(t, u) <= t.weapon.range + TOWER_REACH);
  });
}

/** How dangerous t is to this army: its damage per second against the army's armour mix, per hp it has left. */
export function threatValue(t, army) {
  if (!army.length) return 0;
  const avg = army.reduce((a, u) => a + dps(t.weapon, u.armour), 0) / army.length;
  return avg / Math.max(1, t.hp);
}

/** The building (or harvester) the army should go for when nothing is shooting back, or null. */
export function nextObjective(sim, army, enemies) {
  if (!army.length) return null;
  const cx = army.reduce((a, e) => a + e.x, 0) / army.length, cy = army.reduce((a, e) => a + e.y, 0) / army.length;
  let best = null, bs = -Infinity;
  for (const t of enemies) {
    const pr = t.kind === "building" ? PRIORITY[sim.tech.buildings[t.type]?.role] ?? 2 : t.job ? 3 : 0;
    if (!pr) continue;
    const s = (pr * 10) / (1 + Math.hypot(t.x - cx, t.y - cy) / 15);
    if (s > bs + 1e-9 || (Math.abs(s - bs) <= 1e-9 && t.id < best.id)) { bs = s; best = t; }
  }
  return best;
}

/** Each fighter's target among the threats: best counter, nearest, most dangerous, spread against overkill. */
export function assign(sim, fighters, threats, army = fighters) {
  const value = new Map(threats.map((t) => [t.id, threatValue(t, army)]));
  // Comparative advantage: a unit leans towards the armour it beats better than the rest of the army does
  // (flame rigs burn infantry, rockets crack armour), so the counters sort themselves out.
  const avgEff = {};
  for (const t of threats) {
    if (avgEff[t.armour] == null) avgEff[t.armour] = fighters.reduce((a, u) => a + (u.weapon.vs?.[t.armour] ?? 1), 0) / Math.max(1, fighters.length);
  }
  const coming = new Map(); // target id → damage per second already assigned
  const out = new Map(); // fighter id → target
  for (const u of [...fighters].sort((a, b) => a.id - b.id)) {
    let best = null, bs = -Infinity;
    for (const t of threats) {
      const eff = u.weapon.vs?.[t.armour] ?? 1;
      const edge = eff / Math.max(0.05, avgEff[t.armour]);
      const d = Math.max(0, sim.reach(u, t) - u.weapon.range);
      let s = (eff * edge * (value.get(t.id) + 1e-6)) / (1 + d / 5);
      if ((coming.get(t.id) || 0) > t.hp * OVERKILL) s *= 0.3;
      if (s > bs + 1e-12 || (Math.abs(s - bs) <= 1e-12 && t.id < best.id)) { bs = s; best = t; }
    }
    if (!best) continue;
    out.set(u.id, best);
    coming.set(best.id, (coming.get(best.id) || 0) + dps(u.weapon, best.armour));
  }
  return out;
}

/** One plan for `owner`'s army on assault. Returns what it decided ({threats, objective}) for tests and the HUD. */
export function assaultStep(sim, owner) {
  const { army, enemies } = survey(sim, owner);
  if (!army.length) return null;
  const fighters = army.filter((e) => e.weapon);
  const lobby = army.filter((e) => e.capture && !e.weapon);
  const threats = threatsTo(sim, army, enemies);
  const orders = new Map(); // key "attack|target" or "attackmove|target" → ids
  const order = (u, type, t) => {
    const key = `${type}|${t.id}`;
    if (u.assaultTarget === key && (u.order?.target === t.id || u.order?.type === "attackmove")) return; // already on it
    u.assaultTarget = key;
    if (!orders.has(key)) orders.set(key, { type, t, ids: [] });
    orders.get(key).ids.push(u.id);
  };
  let objective = null;
  if (threats.length) {
    for (const [id, t] of assign(sim, fighters, threats, army)) order(army.find((e) => e.id === id), "attack", t);
  } else {
    objective = nextObjective(sim, army, enemies);
    if (objective) for (const u of fighters) order(u, sim.reach(u, objective) > NEAR ? "attackmove" : "attack", objective);
  }
  const goal = objective;
  if (goal && goal.kind === "building") {
    for (const u of lobby) {
      const key = `capture|${goal.id}`;
      if (u.assaultTarget === key) continue;
      u.assaultTarget = key;
      sim.issue({ type: "capture", ids: [u.id], target: goal.id, keepAssault: true });
    }
  }
  for (const { type, t, ids } of [...orders.values()].sort((a, b) => a.t.id - b.t.id)) {
    if (type === "attack") sim.issue({ type: "attack", ids, target: t.id, keepAssault: true });
    else sim.issue({ type: "attackmove", ids, x: t.x, y: t.y, keepAssault: true });
  }
  return { threats, objective };
}
