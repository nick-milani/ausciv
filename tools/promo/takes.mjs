// The takes: each scripts the game on the virtual clock (see tools/promo.mjs, director()) and records frames.
// Times are seconds of game (virtual) time; the edit (edit.mjs) picks the in and out points from these frames.

/** Open a battle; optionally put AI on player 0 too, and track where the shooting is (window.__heat). */
async function battle(d, id, { ai0 = null, storage, reveal = true } = {}) {
  await d.open(`battle=${id}`, { storage });
  await d.until(() => window.__app.battle?.sim && !window.__app.battle.cinematic, { max: 900 });
  await d.eval(async ([ai0, reveal]) => {
    const sim = window.__app.battle.sim;
    // the film crew's view: no shroud, no "click the war rig" banner
    const st = document.createElement("style");
    st.textContent = ".battle-demo { display: none !important; }";
    document.head.append(st);
    if (ai0) {
      const { createAI } = await import("/js/game/ai.js");
      sim.addController(createAI(sim, 0, ai0).tick);
    }
    // where the fighting is: recent shots and hits, by game time
    const heat = (window.__heat = []);
    const step = sim.step.bind(sim);
    sim.step = (...a) => {
      const r = step(...a);
      if (reveal) { const f = sim.fog[0]; f.explored.fill(1); f.visible.fill(1); }
      for (const e of sim.events) if (e.type === "shot" || e.type === "hit") heat.push({ x: e.x, y: e.y, t: sim.tick, owner: e.owner });
      while (heat.length > 600) heat.shift();
      return r;
    };
    // the camera, set directly (the director moves it every frame)
    window.__cam = (x, y, s) => { const c = window.__app.cam; c.stop(); if (s) c.scale = s; c.x = x; c.y = y; c.clamp?.(); window.__app.requestDraw(); };
    window.__ease = (x, y, s, k = 0.08) => { const c = window.__app.cam; window.__cam(c.x + (x - c.x) * k, c.y + (y - c.y) * k, s ? Math.exp(Math.log(c.scale) + (Math.log(s) - Math.log(c.scale)) * k) : 0); };
    /** The middle of the fiercest fighting in the last `ticks` (shot and hit events), or null. */
    window.__hot = (ticks = 60, near = null) => {
      const now = sim.tick, pts = heat.filter((h) => now - h.t <= ticks);
      if (!pts.length) return null;
      let best = null, bn = 0;
      for (const p of pts) {
        if (near && Math.hypot(p.x - near[0], p.y - near[1]) > near[2]) continue;
        let n = 0, sx = 0, sy = 0;
        for (const q of pts) if (Math.hypot(p.x - q.x, p.y - q.y) < 4) { n++; sx += q.x; sy += q.y; }
        if (n > bn) { bn = n; best = [sx / n, sy / n, n]; }
      }
      return best;
    };
  }, [ai0, reveal]);
}

/** The camera eases toward the fighting every frame (or holds if there is none). */
const chase = (d, scale, k = 0.06, near = null) => async () => {
  await d.eval(([s, k, near]) => { const h = window.__hot(80, near); if (h) window.__ease(h[0], h[1], s, k); else window.__ease(window.__app.cam.x, window.__app.cam.y, s, k); }, [scale, k, near]);
};

const COLLECTIVE_AI = { buildOrder: ["power", "refinery", "barracks", "power", "factory", "defence", "refinery", "lab", "power", "defence"], waves: [{ at: 200, size: 5 }, { at: 330, size: 8 }, { at: 460, size: 12 }] };
const DEEPSEAM_AI = { buildOrder: ["power", "refinery", "barracks", "kennel", "power", "factory", "kennel", "defence", "power"], waves: [{ at: 170, size: 6 }, { at: 260, size: 9 }, { at: 360, size: 12 }], army: { beasts: ["good_boy", "emu", "croc_dozer", "drop_bear", "emu", "good_boy"] } };

export const TAKES = {
  /** The cold open, whole: plain "Australia", the red target, the strike, the archive card, the dive to the war rig. */
  async coldopen(d) {
    await d.open("", { clean: false }); // the bait is the plain map with its top bar, as usaciv looks
    await d.start();
    await d.until(() => document.querySelector(".intro-target:not(.waiting)"), { max: 600 });
    await d.wait(2500);
    await d.click(".intro-target");
    await d.until(() => document.querySelector(".intro-timeline .it-go"), { max: 900 });
    await d.wait(4600);
    await d.click(".intro-timeline .it-go");
    await d.until(() => !document.body.classList.contains("intro-fake") && !window.__app.cam.flight && !window.__app.battle?.cinematic, { max: 900 });
    await d.wait(1000);
    d.stop();
  },

  /** The twist cutscene, whole (the VHS player, 320×200 in 256 colours). */
  async twist(d) {
    await d.open("cutscene=twist");
    await d.until(() => document.querySelector(".cutscene canvas"), { max: 600 });
    await d.record(43);
  },

  /** The Deep Seam's briefing (the landlord and his crocodiles). */
  async dsbrief(d) {
    await d.open("cutscene=ds_briefing");
    await d.until(() => document.querySelector(".cutscene canvas"), { max: 600 });
    await d.record(37);
  },

  /** The Collective's Mission 1 briefing (Harrow and the crew). */
  async brief(d) {
    await d.open("cutscene=briefing");
    await d.until(() => document.querySelector(".cutscene canvas"), { max: 600 });
    await d.record(37);
  },

  /** The RMX title card, then "Choose your side". */
  async title(d) {
    await d.open("map");
    await d.wait(800);
    await d.start();
    d.eval(() => { window.__tc = window.__app.campaign.titleCard(); });
    await d.wait(4800);
    d.eval(() => { window.__app.campaign.chooseSide(); });
    await d.wait(3500);
    await d.click(".cs2-side.cs2-good");
    await d.wait(600);
    d.stop();
  },

  /** The campaign map: the Collective's ten missions, two won. */
  async campaign(d) {
    await d.open("campaign=1", { clean: false, storage: { "ausciv.save.v1": { prologueDone: true, tookCommand: true, side: "good", faction: "collective", done: { mission1: true, "c-spodumene": true } } } });
    await d.wait(1500);
    await d.record(7);
  },

  /** Base building: the Collective (on autopilot) unpacks its camp and builds up, at 4× speed. */
  async base(d) {
    await battle(d, "mission1", { ai0: COLLECTIVE_AI });
    const v = await d.eval(() => { const c = window.__app.cam; return [c.x, c.y, c.scale]; });
    await d.eval((v) => window.__cam(v[0] - 3, v[1] + 1, 104), v);
    await d.wait(500);
    // 12 s of film = 48 s of game: the camp deploys, the scaffolding rises
    await d.record(12, async (i) => { if (i % 2 === 0) await d.eval((v) => window.__ease(v[0] - 3.5, v[1] + 0.5, 92, 0.01), v); }, { frame: 4000 / 30 });
    // later, at 1×: a working base, crawlers hauling ore
    await d.wait(150000, { frame: 250 });
    await d.eval((v) => window.__cam(v[0] - 4, v[1] + 1, 84), v);
    await d.wait(300);
    await d.record(8, async () => { await d.eval((v) => window.__ease(v[0] - 1, v[1], 96, 0.004), v); });
  },

  /** The Deep Seam's leased beasts charge a Collective camp (ds-mission1, with a pack of beasts added for the shot). */
  async beasts(d) {
    await d.scenario("ds-mission1", (sc) => {
      sc.units.push(
        { type: "good_boy", owner: 0, cell: [47.5, 70.5], count: 5 },
        { type: "emu", owner: 0, cell: [49.5, 73.5], count: 4 },
        { type: "croc_dozer", owner: 0, cell: [51.5, 71.5], count: 2 },
        { type: "drop_bear", owner: 0, cell: [48.5, 76.5], count: 3 },
        { type: "security_crew", owner: 1, cell: [36.5, 76.5], count: 6 },
        { type: "war_rig", owner: 1, cell: [35.5, 80.5], count: 2 },
      );
      return sc;
    });
    await battle(d, "ds-mission1");
    const g = await d.eval(() => { const g = window.__app.battle.sim.grid; return [g.ox, g.oy]; });
    await d.eval((g) => {
      const sim = window.__app.battle.sim;
      const ids = sim.entities.filter((e) => e.owner === 0 && ["good_boy", "emu", "croc_dozer", "drop_bear"].includes(e.type)).map((e) => e.id);
      sim.issue({ type: "attackmove", owner: 0, ids, x: g[0] + 30, y: g[1] + 78 });
      window.__pack = ids;
    }, g);
    // the pack's middle, until the fighting starts; then the fighting
    const pack = async (s, k) => d.eval(([s, k]) => {
      const sim = window.__app.battle.sim, ids = new Set(window.__pack);
      const us = sim.entities.filter((e) => ids.has(e.id) && e.hp > 0);
      const h = window.__hot(50);
      if (h && h[2] > 6) return window.__ease(h[0], h[1], s, k);
      if (us.length) window.__ease(us.reduce((a, e) => a + e.x, 0) / us.length, us.reduce((a, e) => a + e.y, 0) / us.length, s, k);
    }, [s, k]);
    await pack(150, 1);
    await d.record(16, () => pack(150, 0.05));
  },

  /** Portland: the Deep Seam's landing craft hit the east beach (Hold the Bay; the Collective on autopilot). */
  async portland(d) {
    await battle(d, "portland", { ai0: COLLECTIVE_AI });
    await d.wait(52000, { frame: 250 });
    const g = await d.eval(() => { const g = window.__app.battle.sim.grid; return [g.ox, g.oy]; });
    // from the bay to the beach: the barges' route
    const from = [g[0] + 99, g[1] + 84], to = [g[0] + 80, g[1] + 66];
    await d.eval((p) => window.__cam(p[0], p[1], 64), from);
    await d.record(22, async (i) => {
      await d.eval(([from, to, i]) => {
        const sim = window.__app.battle.sim;
        const boats = sim.entities.filter((e) => e.owner === 1 && e.hp > 0 && e.kind !== "building");
        let x = 0, y = 0, n = 0;
        for (const b of boats) if (Math.hypot(b.x - to[0], b.y - to[1]) < 40) { x += b.x; y += b.y; n++; }
        const h = window.__hot(60, [to[0], to[1], 14]);
        const tx = h && i > 300 ? h[0] : n ? x / n : from[0], ty = h && i > 300 ? h[1] : n ? y / n : from[1];
        window.__ease(tx, ty, 64 + Math.min(1, i / 400) * 30, 0.04);
      }, [from, to, i]);
    });
  },

  /** The Mad Max shot: the commander's war rig, close, on the move in the prologue (the Collective on autopilot). */
  async warrig(d) {
    await battle(d, "prologue");
    await d.wait(6000);
    const rig = () => d.eval(() => { const r = window.__app.battle.sim.entities.find((e) => e.tag === "commander" && e.hp > 0) || window.__app.battle.sim.entities.find((e) => e.type === "war_rig" && e.owner === 0 && e.hp > 0); return r ? [r.x, r.y] : null; });
    const r0 = await rig();
    await d.eval((r) => window.__cam(r[0], r[1], 300), r0);
    await d.record(9, async (i) => {
      const r = await rig();
      if (r) await d.eval(([r, i]) => window.__ease(r[0] + 0.12, r[1], 300 - i * 0.4, 0.12), [r, i]);
    });
  },
};
