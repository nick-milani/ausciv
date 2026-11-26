// Combat effects (spec "Combat: what makes it exciting"): tracers, muzzle flashes, projectiles, impacts, explosions,
// burning wrecks, rubble where buildings fell, smoke and fire on damaged buildings, and screen shake on heavy hits.
// Everything here is render-only: it reads sim.events each tick and sim.projectiles each frame, never the other way.

const WRECK_S = 25, RUBBLE_S = 45;

export function createEffects() {
  const fx = []; // {kind, x, y, t0, ttl, ...}
  const decals = []; // wrecks and rubble: {kind, x, y, t0, ttl, dir, w, h}
  let shake = 0;

  function consume(sim, me, camView, now) {
    for (const ev of sim.events) {
      if (ev.type === "shot") {
        fx.push({ kind: ev.kind === "bullet" ? "tracer" : "flash", x: ev.x, y: ev.y, tx: ev.tx, ty: ev.ty, t0: now, ttl: ev.kind === "bullet" ? 90 : 120 });
      } else if (ev.type === "impact") {
        fx.push({ kind: ev.kind === "flame" ? "burn" : ev.kind === "bullet" ? "spark" : "blast", x: ev.x, y: ev.y, t0: now, ttl: ev.kind === "bullet" ? 160 : 420, r: ev.kind === "shell" ? 0.35 : 0.25 });
        if (ev.kind === "shell" || ev.kind === "rocket" || ev.kind === "missile") nearShake(ev, camView, 2);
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
          for (let k = 0; k < 6; k++) fx.push({ kind: "blast", x: ev.x + (Math.sin(k * 2.1) * ev.w) / 3, y: ev.y + (Math.cos(k * 1.7) * ev.h) / 3, t0: now + k * 140, ttl: 650, r: 0.7 });
          decals.push({ kind: "rubble", x: ev.x, y: ev.y, w: ev.w, h: ev.h, t0: now, ttl: RUBBLE_S * 1000 });
          nearShake(ev, camView, 9);
        } else {
          fx.push({ kind: "blast", x: ev.x, y: ev.y, t0: now, ttl: ev.kind === "infantry" ? 350 : 700, r: ev.kind === "infantry" ? 0.25 : 0.6 });
          decals.push({ kind: ev.kind === "infantry" ? "body" : "wreck", x: ev.x, y: ev.y, t0: now, ttl: (ev.kind === "infantry" ? 8 : WRECK_S) * 1000, dir: (ev.id * 1.7) % 6.28 });
          if (ev.kind !== "infantry") nearShake(ev, camView, 4);
        }
      }
    }
    // Keep the lists bounded.
    if (fx.length > 600) fx.splice(0, fx.length - 600);
    if (decals.length > 200) decals.splice(0, decals.length - 200);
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
  function drawOver(ctx, sim, now, px, visible) {
    for (const p of sim.projectiles) {
      if (!visible(p.x, p.y)) continue;
      if (p.kind === "bullet") continue; // tracers show bullets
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
    for (let k = fx.length - 1; k >= 0; k--) {
      const f = fx[k];
      const age = (now - f.t0) / f.ttl;
      if (age < 0) continue;
      if (age >= 1) { fx.splice(k, 1); continue; }
      if (f.kind === "beam") {
        const a = 1 - age;
        ctx.lineCap = "round";
        for (const [wd, col] of [[0.3, `rgba(255,40,200,${0.35 * a})`], [0.12, `rgba(255,120,230,${0.9 * a})`], [0.04, `rgba(255,255,255,${a})`]]) {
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
    // Damaged buildings smoke below half health and burn below a quarter.
    for (const b of sim.entities) {
      if (b.kind !== "building" || b.hp > b.maxHp * 0.5 || !visible(b.x, b.y)) continue;
      const t = now / 1000 + b.id;
      smoke(ctx, b.x - b.w * 0.2, b.y - b.h * 0.6, t, 0.45);
      if (b.hp < b.maxHp * 0.25) { fire(ctx, b.x + b.w * 0.15, b.y - b.h * 0.2, t, 0.5); smoke(ctx, b.x + b.w * 0.2, b.y - b.h * 0.7, t + 1, 0.55); }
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

  return { consume, drawUnder, drawOver, shakeOffset, get busy() { return fx.length > 0 || shake > 0; } };
}
