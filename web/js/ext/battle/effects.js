// Combat effects (spec "Combat: what makes it exciting"): tracers, muzzle flashes, projectiles, impacts, explosions,
// burning wrecks, rubble where buildings fell, smoke and fire on damaged buildings, and screen shake on heavy hits.
// Everything here is render-only: it reads sim.events each tick and sim.projectiles each frame, never the other way.

import { drawDeathV } from "./vunits.js";
import { BEASTS } from "./vbeasts.js";
import { factionOf } from "./vector.js";

const WRECK_S = 25, RUBBLE_S = 45;

export function createEffects() {
  const fx = []; // {kind, x, y, t0, ttl, ...}
  const decals = []; // wrecks and rubble: {kind, x, y, t0, ttl, dir, w, h}
  const deaths = []; // {d: {type, x, y, dir, radius, F, skin, id}, t0}
  const anim = new Map(); // id → {shot, hit, built, aim, dir, radius, owner, type}
  let shake = 0;
  const A = (id) => { let a = anim.get(id); if (!a) anim.set(id, (a = {})); return a; };

  /** Remember what a unit looks like as it is drawn (its facing, size), for its death animation. */
  function note(e) { const a = A(e.id); a.dir = e.dir; a.radius = e.radius; a.owner = e.owner; a.type = e.type; }
  /** A unit's or building's animation state now: seconds since its last shot, hit and placement; its aim. */
  function animOf(id, now) {
    const a = anim.get(id);
    if (!a) return {};
    return { shotAge: a.shot ? (now - a.shot) / 1000 : 9, hitAge: a.hit ? (now - a.hit) / 1000 : 9, builtAge: a.built ? (now - a.built) / 1000 : 99, aim: a.aim };
  }

  function consume(sim, me, camView, now, factions = {}) {
    for (const ev of sim.events) {
      if (ev.type === "shot") {
        const a = A(ev.id);
        a.shot = now;
        a.aim = Math.atan2(ev.ty - ev.y, ev.tx - ev.x);
        if (ev.kind === "bite") fx.push({ kind: "chomp", x: ev.tx, y: ev.ty - 0.12, t0: now, ttl: 280 }); // jaws, at the victim
        else if (ev.kind === "laser") { // the SharkTank's head laser: red, from the lens (up and ahead of the tank) to the target
          const side = Math.cos(a.aim) < -0.05 ? -1 : 1;
          fx.push({ kind: "beam", red: true, x: ev.x + side * 0.3, y: ev.y - 0.62, tx: ev.tx, ty: ev.ty - 0.1, t0: now, ttl: 320 });
        } else fx.push({ kind: ev.kind === "bullet" ? "tracer" : "flash", x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t0: now, ttl: ev.kind === "bullet" ? 110 : 120 });
        if (ev.kind === "bullet") { // brass casings spinning out sideways
          const side = a.aim + Math.PI / 2;
          fx.push({ kind: "casing", x: ev.x, y: ev.y - 0.25, vx: Math.cos(side) * 0.5, vy: Math.sin(side) * 0.3, t0: now, ttl: 520, spin: ev.id });
        } else if (ev.kind === "rocket" || ev.kind === "missile") {
          fx.push({ kind: "puff", x: ev.x - Math.cos(a.aim) * 0.2, y: ev.y - 0.25 - Math.sin(a.aim) * 0.1, t0: now, ttl: 700, r: 0.18 });
        }
      } else if (ev.type === "hit") {
        A(ev.id).hit = now;
      } else if (ev.type === "built") {
        if (sim.tick > 2) A(ev.id).built = now;
      } else if (ev.type === "impact") {
        if (ev.kind === "bite") continue; // the chomp is the impact
        fx.push({ kind: ev.kind === "flame" ? "burn" : ev.kind === "bullet" ? "spark" : "blast", x: ev.x, y: ev.y, t0: now, ttl: ev.kind === "bullet" ? 160 : 420, r: ev.kind === "shell" ? 0.35 : 0.25 });
        if (ev.kind === "shell" || ev.kind === "rocket" || ev.kind === "missile") {
          nearShake(ev, camView, 2);
          fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, ttl: 380, r: 0.5 });
          for (let k = 0; k < 7; k++) fx.push({ kind: "dirt", x: ev.x, y: ev.y, vx: Math.cos(k * 0.9 + ev.x) * (0.4 + (k % 3) * 0.25), vy: -(0.8 + (k % 4) * 0.3), t0: now, ttl: 650 });
        }
      } else if (ev.type === "zap") {
        // The rogue Core's beam: magenta, from the Core to its target.
        fx.push({ kind: "beam", x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t0: now, ttl: 500 });
        nearShake(ev, camView, 3);
      } else if (ev.type === "core-online") {
        fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, ttl: 2400, r: 14 });
        fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now + 500, ttl: 2400, r: 22 });
        shake = 14;
      } else if (ev.type === "death") {
        if (ev.kind === "building") {
          for (let k = 0; k < 8; k++) fx.push({ kind: "blast", x: ev.x + (Math.sin(k * 2.1) * ev.w) / 3, y: ev.y + (Math.cos(k * 1.7) * ev.h) / 3, t0: now + k * 120, ttl: 650, r: 0.7 });
          for (let k = 0; k < 14; k++) fx.push({ kind: "debris", x: ev.x, y: ev.y - 0.3, vx: Math.cos(k * 0.45) * (0.6 + (k % 4) * 0.4), vy: -(1.4 + (k % 5) * 0.4), t0: now + (k % 3) * 80, ttl: 1300, spin: k });
          fx.push({ kind: "ring", x: ev.x, y: ev.y, t0: now, ttl: 700, r: Math.max(ev.w, ev.h) * 1.4 });
          decals.push({ kind: "rubble", x: ev.x, y: ev.y, w: ev.w, h: ev.h, t0: now, ttl: RUBBLE_S * 1000 });
          nearShake(ev, camView, 9);
        } else if (BEASTS[ev.item]) { // a beast flops over in a puff of dust and fur: no blast, no wreck
          fx.push({ kind: "puff", x: ev.x, y: ev.y - 0.1, t0: now, ttl: 700, r: 0.22 });
          const a = anim.get(ev.id) || {};
          deaths.push({ d: { type: ev.item, x: ev.x, y: ev.y, dir: a.dir ?? 0, radius: a.radius, id: ev.id, F: factionOf(factions[ev.owner]) }, t0: now });
          anim.delete(ev.id);
        } else {
          fx.push({ kind: "blast", x: ev.x, y: ev.y, t0: now, ttl: ev.kind === "infantry" ? 350 : 700, r: ev.kind === "infantry" ? 0.25 : 0.6 });
          const a = anim.get(ev.id) || {};
          deaths.push({ d: { type: ev.item, x: ev.x, y: ev.y, dir: a.dir ?? 0, radius: a.radius, id: ev.id, F: factionOf(factions[ev.owner]), skin: Math.floor(((ev.id * 2654435761) >>> 0) / 4294967296 * 8) }, t0: now });
          anim.delete(ev.id);
          decals.push({ kind: ev.kind === "infantry" ? "body" : "wreck", x: ev.x, y: ev.y, t0: now, ttl: (ev.kind === "infantry" ? 8 : WRECK_S) * 1000, dir: (ev.id * 1.7) % 6.28 });
          if (ev.kind !== "infantry") nearShake(ev, camView, 4);
        }
      }
    }
    // Keep the lists bounded.
    if (fx.length > 600) fx.splice(0, fx.length - 600);
    if (decals.length > 200) decals.splice(0, decals.length - 200);
    if (deaths.length > 60) deaths.splice(0, deaths.length - 60);
  }

  function nearShake(ev, v, amount) {
    if (v && ev.x > v.x0 - 2 && ev.x < v.x1 + 2 && ev.y > v.y0 - 2 && ev.y < v.y1 + 2) shake = Math.min(14, shake + amount);
  }

  /** Under the units: wrecks, bodies, rubble. World units (km). */
  function drawUnder(ctx, now) {
    for (let k = decals.length - 1; k >= 0; k--) {
      const d = decals[k];
      const age = (now - d.t0) / d.ttl;
      if (age >= 1) { decals.splice(k, 1); continue; }
      const a = age > 0.8 ? (1 - age) / 0.2 : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(d.x, d.y);
      if (d.kind === "rubble") {
        ctx.fillStyle = "rgba(40,30,24,.85)";
        ctx.beginPath();
        ctx.ellipse(0, 0, d.w * 0.55, d.h * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#6a625a";
        for (let i = 0; i < 14; i++) {
          const x = Math.sin(i * 12.9) * d.w * 0.4, y = Math.cos(i * 7.3) * d.h * 0.4, s = 0.08 + (i % 4) * 0.04;
          ctx.fillRect(x - s / 2, y - s / 2, s, s * 0.7);
        }
        if (age < 0.6) smoke(ctx, 0, -0.2, now / 1000 + d.x, 0.5);
      } else if (d.kind === "wreck") {
        ctx.rotate(d.dir);
        ctx.fillStyle = "#1c1814";
        ctx.fillRect(-0.4, -0.25, 0.8, 0.5);
        ctx.fillStyle = "#3a2e26";
        ctx.fillRect(-0.3, -0.18, 0.5, 0.36);
        if (age < 0.5) { ctx.rotate(-d.dir); fire(ctx, 0, -0.05, now / 1000 + d.x, 0.35); smoke(ctx, 0, -0.3, now / 1000 + d.x, 0.4); }
      } else {
        ctx.fillStyle = "rgba(60,20,10,.55)";
        ctx.beginPath();
        ctx.ellipse(0, 0.05, 0.12, 0.06, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** Over the units: projectiles in flight, tracers, flashes, impacts, explosions; smoke/fire on damaged buildings. */
  function drawOver(ctx, sim, now, px, visible, explored = visible) {
    for (const p of sim.projectiles) {
      if (!visible(p.x, p.y)) continue;
      if (p.kind === "bullet" || p.kind === "bite" || p.kind === "laser") continue; // tracers, jaws and beams show these
      const ang = Math.atan2(p.ty - p.y, p.tx - p.x);
      if (p.kind === "flame") {
        ctx.fillStyle = "rgba(255,150,40,.85)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(px * 3, 0.07), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,240,160,.9)";
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(px * 1.5, 0.035), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = p.kind === "shell" ? "#fff0b0" : "#ffffff";
        ctx.lineWidth = Math.max(px * 2, 0.03);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(ang) * 0.18, p.y - Math.sin(ang) * 0.18);
        ctx.stroke();
        if (p.kind !== "shell") smoke(ctx, p.x - Math.cos(ang) * 0.25, p.y - Math.sin(ang) * 0.25, now / 1000, 0.08);
      }
    }
    // Deaths: soldiers falling, vehicles bursting into chunks.
    for (let k = deaths.length - 1; k >= 0; k--) {
      const D = deaths[k];
      if (!visible(D.d.x, D.d.y)) continue;
      if (!drawDeathV(ctx, px, now / 1000, D.d, (now - D.t0) / 1000)) deaths.splice(k, 1);
    }
    for (let k = fx.length - 1; k >= 0; k--) {
      const f = fx[k];
      const age = (now - f.t0) / f.ttl;
      if (age < 0) continue;
      if (age >= 1) { fx.splice(k, 1); continue; }
      if (f.kind === "casing" || f.kind === "dirt" || f.kind === "debris") {
        // Ballistic bits: thrown out, falling under gravity, spinning.
        const tt = (now - f.t0) / 1000;
        const x = f.x + f.vx * tt, y = f.y + f.vy * tt + 2.2 * tt * tt;
        if (!visible(x, y)) continue;
        ctx.save(); ctx.translate(x, y); ctx.rotate(tt * 20 + (f.spin || 0));
        if (f.kind === "casing") { ctx.fillStyle = "#e8c050"; ctx.fillRect(-px * 2, -px * 0.8, px * 4, px * 1.6); }
        else if (f.kind === "dirt") { ctx.fillStyle = `rgba(150,80,44,${1 - age})`; ctx.fillRect(-px * 1.5, -px * 1.5, px * 3, px * 3); }
        else { ctx.fillStyle = `rgba(40,34,30,${1 - age * 0.6})`; ctx.fillRect(-0.05, -0.03, 0.1, 0.06); ctx.fillStyle = "rgba(255,140,40,.8)"; ctx.fillRect(-0.02, -0.01, 0.03, 0.02); }
        ctx.restore();
        continue;
      }
      if (f.kind === "puff") {
        if (!visible(f.x, f.y)) continue;
        ctx.fillStyle = `rgba(210,205,200,${0.6 * (1 - age)})`;
        ctx.beginPath(); ctx.arc(f.x - age * 0.15, f.y - age * 0.25, f.r * (0.5 + age), 0, Math.PI * 2); ctx.fill();
        continue;
      }
      if (f.kind === "beam") {
        const a = 1 - age;
        ctx.lineCap = "round";
        const C = f.red ? [[0.18, `rgba(255,40,20,${0.4 * a})`], [0.07, `rgba(255,110,60,${0.9 * a})`], [0.025, `rgba(255,255,220,${a})`]]
          : [[0.3, `rgba(255,40,200,${0.35 * a})`], [0.12, `rgba(255,120,230,${0.9 * a})`], [0.04, `rgba(255,255,255,${a})`]];
        for (const [wd, col] of C) {
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(px * 2, wd);
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.tx, f.ty);
          ctx.stroke();
        }
        ctx.lineCap = "butt";
        continue;
      }
      if (f.kind === "chomp") {
        // Two rows of teeth snapping shut, then a little "chomp" star.
        if (!visible(f.x, f.y)) continue;
        const r = Math.max(px * 9, 0.13), gap = r * 0.55 * Math.max(0, 1 - age * 2.2), al = 1 - age;
        ctx.fillStyle = `rgba(255,255,255,${al})`; ctx.strokeStyle = `rgba(20,10,6,${al})`; ctx.lineWidth = px;
        for (const s of [-1, 1]) {
          ctx.beginPath(); ctx.moveTo(f.x - r, f.y + s * gap);
          for (let i = 0; i <= 5; i++) ctx.lineTo(f.x - r + (i * 2 * r) / 5 + r / 5, f.y + s * gap - s * (i % 2 ? 0 : r * 0.35));
          ctx.lineTo(f.x + r, f.y + s * (gap + r * 0.25)); ctx.lineTo(f.x - r, f.y + s * (gap + r * 0.25)); ctx.closePath();
          ctx.fill(); ctx.stroke();
        }
        if (age > 0.45) { ctx.fillStyle = `rgba(255,210,90,${al})`; ctx.beginPath(); ctx.arc(f.x, f.y, r * 0.3 * (1 + age), 0, Math.PI * 2); ctx.fill(); }
        continue;
      }
      if (f.kind === "ring") {
        ctx.strokeStyle = `rgba(255,64,200,${(1 - age) * 0.8})`;
        ctx.lineWidth = Math.max(px * 3, 0.15 * (1 - age));
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * age, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      if (!visible(f.x, f.y)) continue;
      if (f.kind === "tracer") {
        ctx.strokeStyle = `rgba(255,236,150,${1 - age})`;
        ctx.lineWidth = Math.max(px * 1.3, 0.015);
        ctx.beginPath();
        ctx.moveTo(f.x + (f.tx - f.x) * age * 0.6, f.y + (f.ty - f.y) * age * 0.6);
        ctx.lineTo(f.tx, f.ty);
        ctx.stroke();
      } else if (f.kind === "flash") {
        ctx.fillStyle = `rgba(255,220,120,${1 - age})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, Math.max(px * 4, 0.1) * (1 - age * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (f.kind === "spark") {
        ctx.fillStyle = `rgba(255,240,180,${1 - age})`;
        ctx.fillRect(f.x - px, f.y - px, px * 2.5, px * 2.5);
      } else {
        // blast / burn: a fireball that swells and fades, a white core, debris specks, then smoke.
        const r = f.r * (0.4 + age * 0.9);
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
        g.addColorStop(0, `rgba(255,250,220,${(1 - age) * 0.95})`);
        g.addColorStop(0.35, `rgba(255,170,50,${(1 - age) * 0.9})`);
        g.addColorStop(0.75, `rgba(200,60,20,${(1 - age) * 0.6})`);
        g.addColorStop(1, "rgba(60,20,10,0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (f.kind === "blast" && f.r > 0.3) {
          ctx.fillStyle = `rgba(40,30,20,${1 - age})`;
          for (let i = 0; i < 6; i++) {
            const a = i * 1.05 + f.x * 3, d = f.r * age * 1.6;
            ctx.fillRect(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d - age * 0.2, px * 3, px * 3);
          }
        }
      }
    }
    // Damaged buildings smoke below half health and burn below a quarter; a known base keeps smoking under the fog.
    for (const b of sim.entities) {
      if (b.kind !== "building" || b.hp > b.maxHp * 0.5 || !explored(b.x, b.y)) continue;
      const t = now / 1000 + b.id, k = Math.max(0.8, Math.min(b.w, b.h) * 0.45), burn = b.hp < b.maxHp * 0.25;
      plume(ctx, b.x - b.w * 0.18, b.y - b.h * 0.35, t, k * (burn ? 1.25 : 1), burn);
      if (b.w * b.h >= 6) plume(ctx, b.x + b.w * 0.22, b.y - b.h * 0.15, t + 2.3, k * 0.75, false);
      if (burn) { fire(ctx, b.x - b.w * 0.18, b.y - b.h * 0.3, t, k * 0.9); fire(ctx, b.x + b.w * 0.2, b.y - b.h * 0.05, t + 1, k * 0.6); }
    }
  }

  /** A column of smoke off a damaged building: puffs swell, drift downwind and thin out as they rise. */
  function plume(ctx, x, y, t, k, black) {
    const N = 9;
    for (let i = 0; i < N; i++) {
      const ph = (t * 0.35 + i / N) % 1, a = (black ? 0.62 : 0.5) * (1 - ph) * Math.min(1, ph * 6);
      const g = black ? 28 + ph * 50 : 60 + ph * 70;
      ctx.fillStyle = `rgba(${g},${g - 4},${g - 8},${a})`;
      ctx.beginPath();
      ctx.arc(x + ph * ph * k * 1.6 + Math.sin(t * 0.9 + i * 1.7) * k * 0.08, y - ph * k * 3.2, k * (0.18 + ph * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function smoke(ctx, x, y, t, s) {
    for (let i = 0; i < 4; i++) {
      const ph = (t * 0.6 + i / 4) % 1;
      ctx.fillStyle = `rgba(70,64,60,${0.45 * (1 - ph)})`;
      ctx.beginPath();
      ctx.arc(x + Math.sin(t + i) * 0.08 + ph * 0.25, y - ph * s * 1.6, s * (0.25 + ph * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function fire(ctx, x, y, t, s) {
    for (let i = 0; i < 3; i++) {
      const f = 0.6 + 0.4 * Math.sin(t * 13 + i * 2);
      ctx.fillStyle = i === 2 ? "rgba(255,240,160,.9)" : i ? "rgba(255,160,40,.85)" : "rgba(220,60,20,.8)";
      ctx.beginPath();
      ctx.ellipse(x + (i - 1) * s * 0.15, y - s * 0.2 * f, s * (0.3 - i * 0.07), s * (0.45 - i * 0.1) * f, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Screen shake: a css offset for the map canvas this frame (px), decaying. */
  function shakeOffset() {
    if (shake < 0.2) { shake = 0; return [0, 0]; }
    shake *= 0.86;
    return [(Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake];
  }

  return { consume, note, animOf, drawUnder, drawOver, shakeOffset, get busy() { return fx.length > 0 || shake > 0; } };
}
