// The enemy AI (M4): a controller that plays one player through the same commands a human issues, so it is as
// deterministic as the rest of the simulation (it reads only sim state; ties break by id).
//
//   const ai = createAI(sim, owner, {waves, buildOrder})   then sim.addController(ai.tick)
//   ai.wavesSent → [{at (s), size, target}]                 for tests and the HUD
//
// On a human player's side it is an autopilot (the cold open): it plays until an {type: "autopilot", on: false}
// command hands the side over.
//
// It thinks in building roles (power, refinery, barracks, factory, lab, defence: techtree.json `role`), so one AI
// plays either faction:
//   * deploys its mobile camp if it has no HQ
//   * works through a build order, adds power when it runs short, keeps a harvester per refinery (+1)
//   * places buildings around its HQ with a one-cell lane round each, so its own exits never get boxed in
//   * trains a mixed army whenever it has credits to spare
//   * sends escalating attack waves on a timer: attack-move to the enemy's nearest building; lobbyists go to
//     capture it. A wave goes when it is due and the army is big enough, or a minute late with what there is
//   * defends: idle units at home rush any of its buildings under attack
//   * pulls units under 30% health back home

const THINK = 10; // ticks between decisions (half a second)
const DEFAULT_ORDER = ["power", "refinery", "barracks", "power", "factory", "defence", "lab", "defence", "power", "refinery", "defence"];
const DEFAULT_WAVES = [{ at: 150, size: 4 }, { at: 300, size: 7 }, { at: 450, size: 11 }];
const ARMY = {
  collective: { infantry: ["security_crew", "security_crew", "heavy_infantry"], vehicles: ["war_rig", "ute"] },
  compact: { infantry: ["private_security", "private_security", "lobbyist"], vehicles: ["branded_drone"] },
  deepseam: { infantry: ["private_security"], vehicles: ["drill_tank", "branded_drone", "drill_tank"],
    beasts: ["good_boy", "emu", "croc_dozer", "good_boy", "drop_bear", "laser_shark"] },
};
// Beasts (the Deep Seam's leased mutant animals) are a garnish, not the army: at most this share of its fighters.
const BEAST_SHARE = 0.25;
const HARVESTER = { collective: "haul_crawler", compact: "armoured_truck", deepseam: "armoured_truck" };

export function createAI(sim, owner, opts = {}) {
  const P = sim.players[owner];
  const order = [...(opts.buildOrder || DEFAULT_ORDER)];
  const army = () => ({ ...ARMY[sim.players[owner].faction], ...(opts.army || {}) }); // a scenario may set its own unit mix
  const waves = (opts.waves || DEFAULT_WAVES).map((w) => ({ ...w }));
  const wavesSent = [];
  let nextWave = 0;
  let step = 0, pick = 0, beastPick = 0, beastWait = 0, defendAt = -999;
  const typeOf = (role) => Object.keys(sim.tech.buildings).find((k) => {
    const b = sim.tech.buildings[k];
    return b.role === role && (!b.faction || [].concat(b.faction).includes(P.faction)) && b.buildable !== false;
  });
  const mine = () => sim.entities.filter((e) => e.owner === owner);
  const hq = () => mine().find((e) => e.kind === "building" && sim.tech.buildings[e.type].role === "hq");
  const count = (role) => mine().filter((e) => e.kind === "building" && sim.tech.buildings[e.type].role === role).length;
  const combat = () => mine().filter((e) => e.kind !== "building" && e.weapon || e.capture);
  const secs = () => sim.tick / 20;

  /** A free spot for `item` near the HQ with a one-cell lane all round (spiral; first fit wins). */
  function spot(item) {
    const h = hq();
    if (!h) return null;
    const [w, hgt] = sim.tech.buildings[item].size;
    const g = sim.grid;
    for (let r = 2; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const cx = h.cx + dx, cy = h.cy + dy;
          if (!sim.canPlace(owner, item, cx, cy).ok) continue;
          let lane = true;
          for (let j = -1; j <= hgt && lane; j++) {
            for (let i = -1; i <= w; i++) {
              if (j >= 0 && j < hgt && i >= 0 && i < w) continue;
              const x = cx + i, y = cy + j;
              if (g.inBounds(x, y) && sim.occupiedAt(y * g.W + x)) { lane = false; break; }
            }
          }
          if (lane) return [cx, cy];
        }
      }
    }
    return null;
  }

  function buildings() {
    // Finished buildings and defences wait to be placed (each category has its own queue).
    for (const cat of ["defences", "buildings"]) {
      const r = P.queues[cat];
      if (!r?.ready) continue;
      const at = spot(r.item);
      if (at) sim.issue({ type: "place", owner, item: r.item, cx: at[0], cy: at[1] });
      else sim.issue({ type: "cancel", owner, category: cat });
      return;
    }
    const q = P.queues.buildings;
    if (q) return;
    // Short of power comes first; then the build order; then more defences and refineries as money allows.
    let role = null;
    if (P.power.demand > 0 && P.power.supply < P.power.demand * 1.05 && count("power") < 8) role = "power";
    else if (order.length) role = order[0];
    else if (P.credits > 2500 && count("defence") < 4) role = "defence"; // towers past the build order only when rich
    else if (P.credits > 2500 && count("refinery") < 3) role = "refinery";
    if (!role) return;
    const item = typeOf(role);
    if (!item) { if (role === order[0]) order.shift(); return; }
    const def = sim.tech.buildings[item];
    const cat = def.category;
    if (P.queues[cat]) return;
    if (!sim.prereqsMet(owner, item)) { if (role === order[0]) order.push(order.shift()); return; }
    if (P.credits < def.cost) return;
    // Never spend the money for a harvester when the refineries have none: without one, the income stops for good.
    const hv = HARVESTER[P.faction];
    if (role !== "power" && hv && count("refinery") && !mine().some((e) => e.job) && P.credits - def.cost < (sim.tech.units[hv]?.cost || 0)) return;
    sim.issue({ type: "build", owner, item });
    if (role === order[0]) order.shift();
  }

  function units() {
    const harvesters = mine().filter((e) => e.job).length;
    const want = count("refinery") + 1;
    const hv = HARVESTER[P.faction];
    if (harvesters < want && hv && !P.queues.vehicles && sim.prereqsMet(owner, hv) && P.credits >= sim.tech.units[hv].cost) {
      sim.issue({ type: "build", owner, item: hv });
      return;
    }
    // Save for the next building in the order first, so the base grows as well as the army.
    // When a wave is due within a minute and the army is short, the army comes first.
    const next = order.length ? typeOf(order[0]) : null;
    const w = waves[nextWave];
    const waveDue = w && secs() > w.at - 60 && combat().filter((e) => !e.wave).length < w.size;
    const reserve = waveDue ? 0 : 300 + (next && sim.prereqsMet(owner, next) ? sim.tech.buildings[next].cost : 0);
    const fighters = combat(), beasts = fighters.filter((e) => sim.tech.units[e.type]?.category === "beasts").length;
    // A beast due (under its share, a Gene Vat standing, none in the vat): the infantry waits while the money is saved.
    const beastList = (army().beasts || []).filter((t) => sim.tech.units[t] && sim.prereqsMet(owner, t));
    const beastDue = beastList.length && !P.queues.beasts && beasts + 1 <= BEAST_SHARE * (fighters.length + 1);
    if (!beastDue) beastWait = secs();
    else if (secs() - beastWait > 120) { beastPick++; beastWait = secs(); } // too dear for now: the next one in line
    for (const cat of ["beasts", "infantry", "vehicles"]) {
      if (P.queues[cat]) continue;
      if (cat === "beasts" && !beastDue) continue;
      if (cat === "infantry" && beastDue && !waveDue && secs() - beastWait < 120) continue; // saves for up to two minutes
      const list = (army()[cat] || []).filter((t) => sim.tech.units[t] && sim.prereqsMet(owner, t));
      if (!list.length) continue;
      if (cat === "beasts") { // beasts wait for the one in line, so the big ones get bought too, not just dingoes
        const item = list[beastPick % list.length];
        if (P.credits - sim.tech.units[item].cost >= reserve) { sim.issue({ type: "build", owner, item }); beastPick++; beastWait = secs(); }
        continue;
      }
      const item = list[pick++ % list.length];
      if (P.credits - sim.tech.units[item].cost >= reserve) sim.issue({ type: "build", owner, item });
    }
  }

  function enemyTarget(from) {
    let best = null, bd = Infinity;
    for (const e of sim.entities) {
      if (sim.ofTeam(e.owner, owner) || e.kind !== "building") continue;
      const d = (e.x - from.x) ** 2 + (e.y - from.y) ** 2;
      if (d < bd || (d === bd && e.id < best.id)) { bd = d; best = e; }
    }
    return best;
  }

  function attack() {
    // endless (an ally that never runs out of plans): past the list, the last wave repeats.
    const w = waves[nextWave] || (opts.endless ? waves[waves.length - 1] : null);
    if (!w || secs() < w.at) return;
    const home = hq();
    const ready = combat().filter((e) => !e.wave && !e.retreating);
    if (ready.length < w.size && secs() < w.at + 60) return;
    if (!ready.length) return;
    const target = enemyTarget(home || ready[0]);
    if (!target) return;
    const group = ready.slice(0, Math.max(w.size, Math.min(ready.length, w.size + 4)));
    for (const e of group) e.wave = nextWave + 1;
    const fighters = group.filter((e) => e.weapon).map((e) => e.id);
    const lobby = group.filter((e) => e.capture).map((e) => e.id);
    if (fighters.length) sim.issue({ type: "attackmove", ids: fighters, x: target.x, y: target.y });
    if (lobby.length) sim.issue({ type: "capture", ids: lobby, target: target.id });
    wavesSent.push({ at: secs(), size: group.length, target: target.type });
    nextWave++;
  }

  function defend() {
    // defendAllies: a teammate's building under attack is answered like its own.
    const hit = sim.events.find((ev) => ev.type === "attacked" && (ev.owner === owner || (opts.defendAllies && sim.ofTeam(ev.owner, owner))));
    if (!hit || secs() - defendAt < 5) return;
    defendAt = secs();
    const ids = combat().filter((e) => !e.wave && !e.target && e.weapon).map((e) => e.id);
    if (ids.length) sim.issue({ type: "attackmove", ids, x: hit.x, y: hit.y });
  }

  function retreat() {
    const home = hq();
    if (!home) return;
    for (const e of combat()) {
      if (e.retreating || e.hp > e.maxHp * 0.3) continue;
      e.retreating = true;
      const [x, y] = sim.exitPoint(home);
      sim.issue({ type: "move", ids: [e.id], x, y });
    }
  }

  function tick() {
    if (P.defeated || P.autopilot === false || P.locked) return; // the human took over, or the Core has the stack
    defend(); // every tick: an attack is answered at once
    if ((step++ + owner) % THINK) return;
    // endless: a wave's survivors with nothing left to do go back in the pool for the next one.
    if (opts.endless) for (const e of combat()) if (e.wave && !e.moving && !e.order && !e.target) e.wave = 0;
    const camp = mine().find((e) => e.type === "mobile_camp");
    if (camp && !hq()) { sim.issue({ type: "deploy", id: camp.id }); return; }
    buildings();
    units();
    attack();
    retreat();
    if (P.faction === "collective" && P.vibe >= 100 && wavesSent.length) sim.issue({ type: "surge", owner });
  }

  return { tick, wavesSent, get nextWave() { return nextWave; } };
}
