// Battle units drawn in code and over-animated in the Neo Geo manner (Nick: "it is my signature"). Every unit is
// alive every frame:
//   infantry   march cycle (legs, arms, helmet bounce, a dust puff at each footfall); idle breathing, weight shift and a
//              glance about; firing: a recoil kick, a 3-frame muzzle star (rockets: a back-blast puff); a hit: a white
//              flash and a stagger; lobbyists talk into a phone and swing a briefcase
//   vehicles   suspension bounce, wheels and tracks rolling, a dust plume, exhaust puffing harder on the move; firing: the
//              body rocks back, the barrel recoils, a muzzle blast; a hit: a white flash and sparks; the drill-tank's bit
//              spins, its vents glow
//   drones     hover bob, rotors blurring, a tilt into the direction of travel, a blinking logo
// Deaths are played by effects.js with drawDeathV(): soldiers fall comically, helmets flying; vehicles burst into
// tumbling chunks and rolling wheels.
//
//   drawUnitV(g, px, t, e, x, y, F, A)   e = the sim entity (type, kind, dir, moving, radius, id, job); x, y its drawn
//                                       position (interpolated); F a FACTION palette; A = {shotAge, hitAge, aim, skin}

import { css, shade } from "../../color.js";
import { FACTION, SKIN, painter, prism, rect, add, O, SKEW, fill, hull, rnd } from "./vector.js";
import { muzzle } from "./vbuildings.js";
import { BEASTS, drawBeast, drawBeastDeath } from "./vbeasts.js";

const TAU = Math.PI * 2;
const INK = "rgba(16,10,6,.9)";

// --- infantry ------------------------------------------------------------------------------------------------------------

const KIND = {
  security_crew: "crew", heavy_infantry: "heavy", private_security: "security", lobbyist: "lobbyist", humanoid: "robot",
};

/** One soldier, feet at (0, 0) in the current transform, ~0.42 km tall. */
function soldier(g, px, t, kind, dir, F, skin, { moving, shotAge = 9, hitAge = 9, seed = 0 }) {
  const fx = Math.cos(dir), fy = Math.sin(dir);
  const side = fx >= 0 ? 1 : -1;
  const back = fy < -0.45, front = fy > 0.45;
  const ph = t * 9 + seed * 3;
  const step = moving ? Math.sin(ph) : 0;
  const heavy = kind === "heavy", suit = kind === "lobbyist", sec = kind === "security", bot = kind === "robot";
  const flesh = bot ? [186, 196, 208] : SKIN[skin]; // a Humanoid is brushed steel all over, with a cyan visor
  // Idle life: breathing, a weight shift, now and then a glance the other way.
  const breathe = moving ? 0 : Math.sin(t * 2.2 + seed) * 0.006;
  const glance = !moving && Math.sin(t * 0.37 + seed * 5) > 0.93 ? -1 : 1;
  const recoil = shotAge < 0.14 ? (1 - shotAge / 0.14) : 0;
  const stagger = hitAge < 0.3 ? Math.sin(hitAge * 30) * (1 - hitAge / 0.3) : 0;
  g.save();
  // Bob on the march (a little hop each stride), a recoil kick back along the facing, a stagger on a hit.
  g.translate(-fx * recoil * 0.03 + stagger * 0.025, moving ? -Math.abs(Math.cos(ph)) * 0.022 : 0);
  g.scale(side, 1);
  g.rotate((recoil * 0.12 + stagger * 0.15) * -1);
  g.lineJoin = "round"; g.lineCap = "round";
  const cloth = bot ? [150, 160, 174] : heavy ? shade(F.cloth, -0.15) : sec ? [34, 34, 40] : suit ? [24, 24, 28] : F.cloth;
  // Legs and boots: a real stride side-on, knees lifting front-on.
  for (const [k, ox] of [[-1, -0.028], [1, 0.028]]) {
    // Side-on, a planted foot slides back at exactly the ground's speed (half a cycle covers half a stride: 2 x 0.085 =
    // STRIDE / 2 in vunits' odometer), then swings forward lifted; the two feet half a cycle apart.
    let sw = 0, lift = 0;
    if (back || front) lift = Math.max(0, step * k) * 0.03;
    else if (moving) {
      const u = (((ph / TAU + (k > 0 ? 0 : 0.5)) % 1) + 1) % 1;
      if (u < 0.5) sw = 0.085 * (1 - 4 * u);
      else { sw = 0.085 * (-1 + 4 * (u - 0.5)); lift = Math.sin((u - 0.5) * TAU) * 0.022; }
    }
    g.strokeStyle = css(shade(cloth, k < 0 ? -0.45 : -0.25)); g.lineWidth = suit ? 0.04 : 0.045;
    g.beginPath(); g.moveTo(ox * 0.6, -0.17); g.lineTo(ox + sw * 0.5, -0.09 - lift); g.lineTo(ox + sw, -0.025 - lift); g.stroke();
    g.fillStyle = suit ? "#0c0c0e" : "#1e1814"; g.beginPath(); g.ellipse(ox + sw + 0.014, -0.018 - lift, 0.032, 0.017, 0, 0, TAU); g.fill();
  }
  // Torso, breathing, lit from the upper left.
  const tw = heavy ? 0.078 : 0.066;
  const tg = g.createLinearGradient(-tw, -0.34, tw, -0.16);
  tg.addColorStop(0, css(shade(cloth, 0.25))); tg.addColorStop(1, css(shade(cloth, -0.25)));
  g.fillStyle = tg; g.beginPath(); g.roundRect(-tw, -0.34 - breathe, tw * 2, 0.19 + breathe, 0.035); g.fill();
  g.strokeStyle = INK; g.lineWidth = px * 0.9; g.stroke();
  if (heavy) {
    g.fillStyle = "#8a8890";
    for (const ox of [-0.078, 0.078]) { g.beginPath(); g.ellipse(ox, -0.32 - breathe, 0.042, 0.03, 0, 0, TAU); g.fill(); g.stroke(); }
    g.fillStyle = "#c8a24a"; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(-0.042 + k * 0.028, -0.24, px * 1.3, 0, TAU); g.fill(); }
  } else if (sec) {
    g.fillStyle = css(F.trim); g.fillRect(-tw, -0.27, tw * 2, 0.014); g.beginPath(); g.arc(0.02, -0.3, 0.014, 0, TAU); g.fill();
  } else if (suit) {
    if (!back) { g.fillStyle = "#e8e4dc"; g.beginPath(); g.moveTo(-0.022, -0.34); g.lineTo(0.022, -0.34); g.lineTo(0, -0.27); g.closePath(); g.fill(); g.fillStyle = css(F.trim); g.fillRect(-0.006, -0.33, 0.012, 0.07); }
  } else {
    g.fillStyle = css(shade(F.cloth, -0.12)); g.fillRect(-0.052, -0.33 - breathe, 0.104, back ? 0.15 : 0.12); // a work vest in the faction colours
    g.fillStyle = css(F.trim); g.fillRect(-0.052, -0.28, 0.104, 0.017); if (back) g.fillRect(-0.052, -0.235, 0.104, 0.017);
  }
  // Arms and weapon: arms swing on the march; the weapon jumps back when it fires.
  const swing = moving && !back && !front ? step * 0.03 : 0;
  const kick = recoil * 0.025;
  if (suit) {
    // A phone to the ear in one hand, the briefcase swinging in the other.
    g.strokeStyle = css(shade(cloth, 0.1)); g.lineWidth = 0.032;
    g.beginPath(); g.moveTo(0.04, -0.32); g.lineTo(0.065, -0.36); g.stroke();
    g.fillStyle = "#101014"; g.fillRect(0.05, -0.41, 0.02, 0.045);
    const bs = moving ? Math.sin(ph + 1) * 0.03 : 0;
    g.beginPath(); g.moveTo(-0.05, -0.31); g.lineTo(-0.06 + bs, -0.2); g.stroke();
    g.fillStyle = "#121214"; g.beginPath(); g.roundRect(-0.1 + bs, -0.2, 0.08, 0.06, 0.01); g.fill();
    g.fillStyle = css(F.trim); g.fillRect(-0.066 + bs, -0.205, 0.012, 0.008);
  } else if (heavy) {
    const ty = -0.4 + swing * 0.3;
    g.fillStyle = "#2a2622"; g.beginPath(); g.roundRect(-0.1 - kick, ty, 0.28, 0.052, 0.015); g.fill(); g.stroke();
    g.fillStyle = "#5a5248"; g.fillRect(0.16 - kick, ty - 0.004, 0.03, 0.06);
    if (shotAge < 0.25) { // back-blast
      const a = shotAge / 0.25;
      g.fillStyle = `rgba(210,200,190,${0.7 * (1 - a)})`; g.beginPath(); g.arc(-0.13 - a * 0.12, ty + 0.025, 0.04 + a * 0.08, 0, TAU); g.fill();
    }
    muzzle(g, px, 0.2 - kick, ty + 0.026, 0, shotAge, 0.09);
  } else if (back) {
    g.strokeStyle = "#1a1816"; g.lineWidth = 0.022; g.beginPath(); g.moveTo(-0.06, -0.36); g.lineTo(0.06, -0.18); g.stroke();
  } else {
    g.strokeStyle = "#1a1816"; g.lineWidth = 0.022;
    const ry = front ? -0.22 : -0.25 + swing;
    const x0 = front ? -0.07 : -0.02 - kick, x1 = front ? 0.08 : 0.17 - kick, y1 = front ? -0.27 : ry - 0.01;
    g.beginPath(); g.moveTo(x0, front ? -0.2 : ry); g.lineTo(x1, y1); g.stroke();
    muzzle(g, px, x1 + 0.01, y1, front ? -0.5 : 0, shotAge, 0.07);
  }
  if (!suit) {
    g.fillStyle = css(flesh);
    if (!back) for (const ax of [0.02, 0.07]) { g.beginPath(); g.arc((heavy ? ax - 0.03 : ax) - kick, heavy ? -0.37 : -0.245 + swing, 0.022, 0, TAU); g.fill(); }
  }
  // Head: face unless we see the back; helmet (or hair, for a lobbyist) with a lit crown; it bounces a beat late.
  const hb = moving ? Math.abs(Math.cos(ph - 0.6)) * 0.008 : 0;
  g.fillStyle = css(flesh); g.beginPath(); g.arc(0.005, -0.385 - breathe, 0.045, 0, TAU); g.fill();
  g.strokeStyle = INK; g.lineWidth = px * 0.9; g.stroke();
  if (!back) {
    g.fillStyle = "#1a120c";
    const ex = front ? [-0.014, 0.022] : [0.022 * glance];
    for (const e of ex) { g.beginPath(); g.arc(e, -0.385 - breathe, px * 1.2, 0, TAU); g.fill(); }
  }
  if (suit) {
    g.fillStyle = ["#1a120c", "#5a3a22", "#c9a060"][skin % 3]; g.beginPath(); g.ellipse(-0.004, -0.415 - breathe, 0.05, 0.03, 0, Math.PI, 0); g.fill();
    if (!back) { g.fillStyle = "#08080a"; g.fillRect(-0.02, -0.395, 0.05, 0.012); } // sunglasses
  } else {
    const helm = bot ? [208, 216, 226] : heavy ? shade(F.dark, 0.2) : sec ? [24, 24, 28] : [238, 236, 226]; // crew: a white hard hat
    const hg = g.createRadialGradient(-0.02, -0.43 - hb, 0, 0, -0.41 - hb, 0.06);
    hg.addColorStop(0, css(shade(helm, 0.45))); hg.addColorStop(1, css(shade(helm, -0.3)));
    g.fillStyle = hg; g.beginPath(); g.ellipse(0, -0.405 - hb - breathe, 0.056, 0.04, 0, Math.PI, 0); g.lineTo(0.062, -0.4 - hb); g.lineTo(-0.062, -0.4 - hb); g.closePath(); g.fill(); g.stroke();
    if (heavy || sec) { g.fillStyle = css(F.trim); g.fillRect(-0.02, -0.406 - hb, 0.064, 0.014); }
    if (bot && !back) { // the visor: a glowing cyan bar, and a chest light
      g.fillStyle = "#36e0ff"; g.shadowColor = "#36e0ff"; g.shadowBlur = px * 6;
      g.fillRect(front ? -0.03 : 0, -0.392 - breathe, front ? 0.07 : 0.045, 0.012);
      g.beginPath(); g.arc(0.012, -0.28, 0.012, 0, TAU); g.fill();
      g.shadowBlur = 0;
    }
  }
  g.restore();
  // A puff of dust at each footfall.
  if (moving && Math.cos(ph) > 0.92) { g.fillStyle = "rgba(200,140,90,.4)"; g.beginPath(); g.ellipse(-fx * 0.04, 0, 0.05, 0.02, 0, 0, TAU); g.fill(); }
}

// --- vehicles --------------------------------------------------------------------------------------------------------------

/** Part specs (in the unit's frame, km, before the size scale): boxes {cx, cy, w, d, z0, h, c}. */
const VEH = {
  war_rig: { cab: 2, flames: true, lightbar: true, spare: true, L: 1.3, W: 0.62, wheels: [[-0.42, 0.33], [0, 0.33], [0.42, 0.33]], gun: { at: -0.2, z: 0.36, len: 0.42 },
    boxes: (F) => [[0, 0, 1.3, 0.62, 0.08, 0.1, F.dark], [-0.18, 0, 0.82, 0.56, 0.18, 0.16, F.body], [0.42, 0, 0.4, 0.54, 0.18, 0.3, shade(F.body, 0.06)]] },
  ute: { cab: 2, flames: true, spare: true, bullbar: true, L: 1.0, W: 0.5, wheels: [[-0.3, 0.27], [0.3, 0.27]], gun: { at: -0.2, z: 0.3, len: 0.25, rocket: true },
    boxes: (F) => [[0, 0, 1.0, 0.5, 0.07, 0.09, F.dark], [-0.2, 0, 0.52, 0.46, 0.16, 0.08, F.body], [0.28, 0, 0.38, 0.46, 0.16, 0.24, shade(F.body, 0.08)]] },
  haul_crawler: { cab: 2, beacon: true, hazard: true, L: 1.4, W: 0.74, tracks: true,
    boxes: (F) => [[0, 0, 1.3, 0.62, 0.1, 0.12, F.dark], [-0.12, 0, 0.95, 0.66, 0.22, 0.32, F.body], [0.5, 0, 0.3, 0.5, 0.22, 0.3, shade(F.body, 0.1)]], bin: true },
  // The Collective's base on wheels, Mad Max style: a long low war-wagon with a supercharged muscle-car nose, side pipes,
  // art-car flames, a bull bar and twin roof guns, the camp's dome folded on the flatbed behind.
  mobile_camp: { cab: 2, flames: true, bullbar: true, spare: true, blower: 0.62, pipes: true, feral: true, wheelR: 1.45, L: 1.65, W: 0.64,
    wheels: [[-0.58, 0.34], [-0.22, 0.34], [0.52, 0.34]], gun: { at: 0.16, z: 0.52, len: 0.42 }, dome: -0.4,
    boxes: (F) => [[0, 0, 1.65, 0.6, 0.08, 0.1, F.dark], [-0.38, 0, 0.86, 0.58, 0.18, 0.07, [120, 110, 96]],
      [0.16, 0, 0.32, 0.54, 0.18, 0.3, shade(F.body, 0.06)], [0.58, 0, 0.42, 0.5, 0.18, 0.13, F.body]] },
  armoured_truck: { cab: 2, beacon: true, plates: true, bullbar: true, L: 1.4, W: 0.7, wheels: [[-0.45, 0.37], [-0.05, 0.37], [0.45, 0.37]],
    boxes: (F) => [[0, 0, 1.4, 0.66, 0.08, 0.12, F.dark], [-0.15, 0, 0.9, 0.64, 0.2, 0.3, F.body], [0.5, 0, 0.34, 0.6, 0.2, 0.32, shade(F.body, 0.1)]], bin: true },
  drill_tank: { plates: true, hazard: true, L: 1.4, W: 0.72, tracks: true, drill: true,
    boxes: (F) => [[-0.1, 0, 1.1, 0.66, 0.1, 0.14, F.dark], [-0.18, 0, 0.8, 0.56, 0.24, 0.24, F.body]] },
};

function vehicle(g, px, t, e, x, y, F, A, k) {
  const spec = VEH[e.type];
  const dir = e.dir || 0, moving = !!e.moving;
  const shot = A.shotAge ?? 9, hit = A.hitAge ?? 9;
  const c = Math.cos(dir), s = Math.sin(dir);
  // Rock back on firing; bounce on the move.
  const rock = shot < 0.2 ? (1 - shot / 0.2) * 0.05 : 0;
  x -= c * rock; y -= s * rock;
  const bounce = moving ? Math.abs(Math.sin(t * 15 + e.id)) * 0.014 : 0;
  const at = (u, v) => [x + (u * c - v * s) * k, y + (u * s + v * c) * k];
  const R = (cx, cy, w, d) => rect(x, y, dir, cx * k, cy * k, w * k, d * k);
  // Dust plume behind, exhaust.
  if (moving) for (let j = 0; j < 6; j++) {
    const q = (t * 1.8 + j / 6 + e.id * 0.13) % 1;
    const [bx, by] = at(-spec.L / 2 - q * 0.8, Math.sin(j * 7 + e.id) * 0.18);
    g.fillStyle = `rgba(196,136,86,${0.38 * (1 - q)})`; g.beginPath(); g.arc(bx, by, (0.06 + q * 0.2) * k, 0, TAU); g.fill();
  }
  const sh = R(0, 0, spec.L, spec.W);
  fill(g, hull(sh.concat(sh.map((p) => [p[0] + 0.3 * k, p[1] + 0.17 * k]))), "rgba(20,10,4,.33)");
  g.save();
  g.translate(0, -bounce);
  // Running gear: tracks (links roll) or wheels (spokes spin), far side first.
  const roll = moving ? t * 10 : 0;
  const WR = spec.wheelR || 1;
  const wheel = (u, v) => {
    const [wx, wy] = at(u, v);
    g.fillStyle = "#16120e"; g.beginPath(); g.ellipse(wx - SKEW * 0.08 * k, wy - 0.06 * k, 0.11 * k * WR, 0.09 * k * WR, dir, 0, TAU); g.fill();
    if (spec.feral) { // chunky tread blocks and a spiked hub
      g.strokeStyle = "#3a332c"; g.lineWidth = px * 1.6;
      for (let j = 0; j < 8; j++) { const a = roll * 0.8 + (j * TAU) / 8; g.beginPath(); g.moveTo(wx - SKEW * 0.08 * k + Math.cos(a) * 0.09 * k * WR, wy - 0.06 * k + Math.sin(a) * 0.075 * k * WR); g.lineTo(wx - SKEW * 0.08 * k + Math.cos(a) * 0.11 * k * WR, wy - 0.06 * k + Math.sin(a) * 0.09 * k * WR); g.stroke(); }
      g.fillStyle = "#b8b2a8"; g.beginPath(); g.moveTo(wx - SKEW * 0.08 * k, wy - 0.06 * k - 0.02 * k); g.lineTo(wx - SKEW * 0.08 * k - 0.07 * k, wy - 0.06 * k); g.lineTo(wx - SKEW * 0.08 * k, wy - 0.06 * k + 0.02 * k); g.fill();
    }
    g.strokeStyle = "#4a4440"; g.lineWidth = px;
    for (let j = 0; j < 3; j++) { const a = roll + (j * Math.PI) / 3; g.beginPath(); g.moveTo(wx - SKEW * 0.08 * k + Math.cos(a) * 0.05 * k, wy - 0.06 * k + Math.sin(a) * 0.04 * k); g.lineTo(wx - SKEW * 0.08 * k - Math.cos(a) * 0.05 * k, wy - 0.06 * k - Math.sin(a) * 0.04 * k); g.stroke(); }
    g.fillStyle = "#8a8480"; g.beginPath(); g.arc(wx - SKEW * 0.08 * k, wy - 0.06 * k, 0.025 * k, 0, TAU); g.fill();
  };
  const track = (v) => {
    const pts = R(0, v, spec.L * 0.95, 0.16);
    prism(g, px, pts, 0, 0.12 * k, [30, 26, 24]);
    g.strokeStyle = "#5a524a"; g.lineWidth = px * 1.2;
    for (let j = 0; j < 9; j++) {
      const u = (((j / 9 + roll / 12) % 1) - 0.5) * spec.L * 0.92;
      const a = add(at(u, v - 0.08), O(0.12 * k)), b = add(at(u, v + 0.08), O(0.12 * k));
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
  };
  const sides = spec.tracks ? [-spec.W / 2 + 0.08, spec.W / 2 - 0.08] : [-1, 1];
  const farFirst = (list) => list.slice().sort((p, q) => at(p[0], p[1])[1] - at(q[0], q[1])[1]);
  if (spec.tracks) {
    const order = sides.slice().sort((a, b) => at(0, a)[1] - at(0, b)[1]);
    track(order[0]);
  } // (the far side's wheels are hidden behind the hull)
  // The body boxes, then the detail that makes them read as machines.
  const boxes = spec.boxes(F);
  const tops = boxes.map(([cx, cy, w, d, z0, h, col]) => prism(g, px, R(cx, cy, w, d), z0 * k, h * k, col));
  details(g, px, t, e, spec, boxes, (u, v, z) => add(at(u, v), O(z * k)), (nu, nv) => {
    const nx = nu * c - nv * s, ny = nu * s + nv * c;
    return ny + nx * SKEW > 0.02;
  }, k, F, moving);
  // Faction stripe along the top edge of the main body, rivets.
  const main = tops[1] || tops[0];
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.8; g.beginPath(); g.moveTo(main[3][0], main[3][1]); g.lineTo(main[2][0], main[2][1]); g.stroke();
  g.fillStyle = "rgba(255,230,200,.5)";
  for (let j = 0; j <= 5; j++) { const p = [main[0][0] + (main[1][0] - main[0][0]) * (j / 5), main[0][1] + (main[1][1] - main[0][1]) * (j / 5)]; g.beginPath(); g.arc(p[0], p[1], px * 0.9, 0, TAU); g.fill(); }
  // Specials: an ore bin (heaped as it fills), the camp's folded dome, the drill.
  if (spec.bin) {
    const load = e.job ? Math.min(1, (e.job.load || 0) / 200) : 0.6;
    if (load > 0.02) {
      const cen = add(at(-0.12, 0), O((0.54 + load * 0.12) * k));
      g.fillStyle = "#b84a22"; g.beginPath(); g.ellipse(cen[0], cen[1], 0.36 * k, 0.2 * k * (0.5 + load * 0.5), dir * 0.3, 0, TAU); g.fill();
      g.fillStyle = "#e07040"; g.beginPath(); g.ellipse(cen[0] - 0.05 * k, cen[1] - 0.04 * k, 0.18 * k, 0.08 * k, dir * 0.3, 0, TAU); g.fill();
    }
  }
  // A supercharger blower through the hood, its belt whirring, and chrome side pipes that spit flame on the move.
  if (spec.blower != null) {
    const top = prism(g, px, R(spec.blower, 0, 0.16, 0.18), 0.31 * k, 0.08 * k, [150, 148, 144]);
    prism(g, px, R(spec.blower + 0.02, 0, 0.1, 0.14), 0.39 * k, 0.05 * k, shade(F.dark, 0.1));
    g.strokeStyle = "#1a1816"; g.lineWidth = px * 1.4;
    for (let j = 0; j < 3; j++) { const u = (j / 3 + (moving ? t * 3 : 0)) % 1; const p = [top[0][0] + (top[1][0] - top[0][0]) * u, top[0][1] + (top[1][1] - top[0][1]) * u]; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + 0.03 * k, p[1] + 0.05 * k); g.stroke(); }
  }
  if (spec.pipes) for (const v of [-spec.W / 2 - 0.02, spec.W / 2 + 0.02]) {
    const a = add(at(0.36, v), O(0.16 * k)), b = add(at(-0.62, v), O(0.16 * k));
    g.strokeStyle = "#2a2826"; g.lineWidth = Math.max(px * 3, 0.05 * k); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.strokeStyle = "#d8d4cc"; g.lineWidth = Math.max(px * 1.4, 0.02 * k); g.beginPath(); g.moveTo(a[0], a[1] - px); g.lineTo(b[0], b[1] - px); g.stroke();
    if (moving && Math.sin(t * 23 + e.id + v * 9) > 0.2) {
      const f = add(at(-0.7, v), O(0.16 * k));
      g.fillStyle = "rgba(255,150,40,.85)"; g.beginPath(); g.ellipse(f[0], f[1], 0.07 * k, 0.035 * k, dir, 0, TAU); g.fill();
      g.fillStyle = "rgba(255,240,180,.9)"; g.beginPath(); g.ellipse(f[0] + 0.01 * k, f[1], 0.035 * k, 0.018 * k, dir, 0, TAU); g.fill();
    }
  }
  // Feral: rust and weld scars over the paint, a spiked ram, cattle horns on the bonnet, a roll cage over the bed.
  if (spec.feral) {
    for (let j = 0; j < 9; j++) { // rust blotches along the near flank and the bed
      const u = -0.75 + rnd(j, 3) * 1.4, z = 0.12 + rnd(j, 4) * 0.2, side = spec.W / 2;
      const p = add(at(u, side), O(z * k));
      g.fillStyle = `rgba(${130 + rnd(j, 5) * 40 | 0},${58 + rnd(j, 6) * 20 | 0},24,${0.45 + rnd(j, 7) * 0.3})`;
      g.beginPath(); g.ellipse(p[0], p[1], (0.04 + rnd(j, 8) * 0.06) * k, (0.02 + rnd(j, 9) * 0.025) * k, dir, 0, TAU); g.fill();
    }
    g.strokeStyle = "rgba(255,226,170,.55)"; g.lineWidth = px; // weld seams
    for (const u of [-0.55, -0.1, 0.38]) { const a = add(at(u, spec.W / 2), O(0.1 * k)), b = add(at(u, spec.W / 2), O(0.3 * k)); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    // The ram: a row of steel spikes jutting forward off the bull bar.
    g.fillStyle = "#cfcac0"; g.strokeStyle = INK; g.lineWidth = px * 0.8;
    for (let j = 0; j < 5; j++) {
      const v = -0.24 + j * 0.12, b0 = add(at(spec.L / 2 + 0.06, v - 0.03), O(0.14 * k)), b1 = add(at(spec.L / 2 + 0.06, v + 0.03), O(0.14 * k)), tp = add(at(spec.L / 2 + 0.24, v), O(0.12 * k));
      g.beginPath(); g.moveTo(b0[0], b0[1]); g.lineTo(tp[0], tp[1]); g.lineTo(b1[0], b1[1]); g.closePath(); g.fill(); g.stroke();
    }
    // Cattle horns on the bonnet.
    const hb = add(at(spec.L / 2 - 0.04, 0), O(0.33 * k));
    g.strokeStyle = "#efe6d2"; g.lineWidth = Math.max(px * 2.4, 0.035 * k); g.lineCap = "round";
    for (const sd of [-1, 1]) { g.beginPath(); g.moveTo(hb[0], hb[1]); g.quadraticCurveTo(hb[0] + sd * 0.2 * k, hb[1] - 0.02 * k, hb[0] + sd * 0.26 * k, hb[1] - 0.16 * k); g.stroke(); }
    // A welded roll cage over the flatbed: three hoops and a spine.
    g.strokeStyle = "#2a2622"; g.lineWidth = Math.max(px * 2, 0.03 * k);
    const hoop = (u) => { const a = add(at(u, -spec.W / 2 + 0.03), O(0.25 * k)), m1 = add(at(u, -spec.W / 2 + 0.06), O(0.62 * k)), m2 = add(at(u, spec.W / 2 - 0.06), O(0.62 * k)), b = add(at(u, spec.W / 2 - 0.03), O(0.25 * k)); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(m1[0], m1[1]); g.lineTo(m2[0], m2[1]); g.lineTo(b[0], b[1]); g.stroke(); };
    for (const u of [-0.74, -0.42, -0.1]) hoop(u);
    const sp0 = add(at(-0.74, 0), O(0.62 * k)), sp1 = add(at(-0.1, 0), O(0.62 * k));
    g.beginPath(); g.moveTo(sp0[0], sp0[1]); g.lineTo(sp1[0], sp1[1]); g.stroke();
  }
  if (spec.dome) {
    const d = add(at(typeof spec.dome === "number" ? spec.dome : -0.2, 0), O(0.24 * k));
    const dg = g.createRadialGradient(d[0] - 0.1 * k, d[1] - 0.18 * k, 0, d[0], d[1] - 0.05 * k, 0.4 * k);
    dg.addColorStop(0, "#f4f0e4"); dg.addColorStop(1, "#9a9284");
    g.fillStyle = dg; g.beginPath(); g.ellipse(d[0], d[1], 0.34 * k, 0.3 * k, 0, Math.PI, 0); g.closePath(); g.fill();
    g.strokeStyle = "rgba(40,30,20,.5)"; g.lineWidth = px; g.stroke();
    g.strokeStyle = css(F.trim); g.lineWidth = px * 1.4; g.beginPath(); g.ellipse(d[0], d[1] - 0.08 * k, 0.32 * k, 0.1 * k, 0, Math.PI, 0); g.stroke();
    const m = add(at(-0.6, 0.2), O(0.24 * k));
    g.strokeStyle = "#3a3632"; g.lineWidth = px * 1.4; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m[0] - SKEW * 0.6 * k, m[1] - 0.6 * k); g.stroke();
    if (Math.floor(t * 2) % 2) { g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(m[0] - SKEW * 0.6 * k, m[1] - 0.6 * k, px * 2.4, 0, TAU); g.fill(); }
  }
  if (spec.drill) {
    // The drill bit: a cone whose spiral bands race toward the tip; the vents glow and throb.
    const base = add(at(0.5, 0), O(0.36 * k)), tip = add(at(1.05, 0), O(0.36 * k));
    const nx = -(tip[1] - base[1]), ny = tip[0] - base[0], nl = Math.hypot(nx, ny) || 1;
    const rb = 0.24 * k, bx = (nx / nl) * rb, by = (ny / nl) * rb;
    fill(g, [[base[0] + bx, base[1] + by], [base[0] - bx, base[1] - by], tip], "#8a8a90");
    g.strokeStyle = "#3a3a40"; g.lineWidth = px * 1.6;
    const spin = (t * (moving || shot < 1 ? 6 : 1.5)) % 1;
    for (let j = 0; j < 5; j++) {
      const u = (j / 5 + spin) % 1, w = 1 - u;
      const p = [base[0] + (tip[0] - base[0]) * u, base[1] + (tip[1] - base[1]) * u];
      g.beginPath(); g.moveTo(p[0] + bx * w, p[1] + by * w); g.lineTo(p[0] - bx * w * 0.6 + (tip[0] - base[0]) * 0.08, p[1] - by * w * 0.6 + (tip[1] - base[1]) * 0.08); g.stroke();
    }
    g.fillStyle = "#4a4a50"; g.beginPath(); g.arc(base[0], base[1], rb * 0.9, 0, TAU); g.fill();
    const glow = 0.6 + 0.4 * Math.sin(t * 6 + e.id);
    for (let j = 0; j < 3; j++) { const p = add(at(-0.35 + j * 0.2, 0), O(0.49 * k)); g.fillStyle = `rgba(255,${110 + 60 * glow},40,${0.8 * glow})`; g.fillRect(p[0] - 0.05 * k, p[1] - 0.02 * k, 0.1 * k, 0.04 * k); }
  }
  // The gun: it tracks its aim; the barrel snaps back on firing; a muzzle blast.
  if (spec.gun) {
    const G = spec.gun, a = A.aim ?? dir;
    const piv = add(at(G.at, 0), O(G.z * k));
    const P = painter(g, px, t);
    P.cylinder(piv[0], piv[1] + 0.06 * k, 0.11 * k, 0.07 * k, [70, 66, 62]);
    const kick = shot < 0.15 ? (1 - shot / 0.15) * 0.08 * k : 0;
    const ca = Math.cos(a), sa = Math.sin(a) * 0.6;
    if (!G.rocket) {
      // A gun shield that turns with the aim: a slab with the faction stripe and a sight.
      const gp = at(G.at, 0);
      const top = prism(g, px, rect(gp[0], gp[1], a, -0.02 * k, 0, 0.24 * k, 0.26 * k), (G.z - 0.02) * k, 0.1 * k, shade(F.dark, 0.25));
      g.strokeStyle = css(F.trim); g.lineWidth = px * 1.4; g.beginPath(); g.moveTo(top[0][0], top[0][1]); g.lineTo(top[1][0], top[1][1]); g.stroke();
      g.fillStyle = "#121212"; g.beginPath(); g.arc((top[0][0] + top[2][0]) / 2, (top[0][1] + top[2][1]) / 2, 0.025 * k, 0, TAU); g.fill();
      // Twin barrels, each kicking back in turn.
      const nx = -sa, ny = ca, nl = Math.hypot(nx, ny) || 1;
      for (const sd of [-1, 1]) {
        const o = [(nx / nl) * 0.035 * k * sd, (ny / nl) * 0.035 * k * sd - 0.02 * k];
        const kk = sd < 0 ? kick : kick * 0.4;
        g.strokeStyle = "#121010"; g.lineWidth = Math.max(px * 2.2, 0.028 * k);
        g.beginPath(); g.moveTo(piv[0] + o[0] - ca * kk, piv[1] + o[1] - sa * kk); g.lineTo(piv[0] + o[0] + ca * (G.len * k - kk), piv[1] + o[1] + sa * (G.len * k - kk)); g.stroke();
        g.strokeStyle = "#5a5652"; g.lineWidth = px; g.beginPath(); g.moveTo(piv[0] + o[0] + ca * (G.len * k * 0.3 - kk), piv[1] + o[1] - px + sa * (G.len * k * 0.3 - kk)); g.lineTo(piv[0] + o[0] + ca * (G.len * k - kk), piv[1] + o[1] - px + sa * (G.len * k - kk)); g.stroke();
      }
      muzzle(g, px, piv[0] + ca * G.len * k, piv[1] - 0.02 * k + sa * G.len * k, Math.atan2(sa, ca), shot, 0.2 * k);
    }
    if (G.rocket) {
      g.fillStyle = "#2a2622"; g.save(); g.translate(piv[0], piv[1]); g.rotate(Math.atan2(sa, ca));
      g.fillRect(-0.08 * k - kick, -0.07 * k, 0.26 * k, 0.14 * k);
      g.fillStyle = "#c83a2a"; for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(0.18 * k - kick, (-0.045 + j * 0.03) * k, 0.012 * k, 0, TAU); g.fill(); }
      g.restore();
      muzzle(g, px, piv[0] + ca * G.len * k, piv[1] + sa * G.len * k, Math.atan2(sa, ca), shot, 0.16 * k);
    }
  }
  // Exhaust stack: puffs, harder on the move.
  const ex = add(at(spec.L * 0.18, spec.W * 0.4), O(0.5 * k));
  for (let j = 0; j < (moving ? 5 : 2); j++) {
    const q = (t * (moving ? 1.6 : 0.6) + j / 5 + e.id * 0.07) % 1;
    g.fillStyle = `rgba(60,56,54,${0.45 * (1 - q)})`; g.beginPath(); g.arc(ex[0] + q * 0.25 * k, ex[1] - q * 0.4 * k, (0.04 + q * 0.09) * k, 0, TAU); g.fill();
  }
  if (spec.tracks) { const order = sides.slice().sort((a, b) => at(0, a)[1] - at(0, b)[1]); track(order[1]); }
  else for (const [u, v] of farFirst(spec.wheels)) wheel(u, v);
  g.restore();
  // Sparks on a hit (outside the white flash).
  if (hit < 0.2) for (let j = 0; j < 6; j++) {
    const a = rnd(e.id * 31 + j, Math.floor(hit * 50)) * TAU, r = (0.1 + hit * 1.6) * k;
    g.strokeStyle = j % 2 ? "#fff4c0" : "#ffa040"; g.lineWidth = px * 1.4;
    g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.6, y - 0.2 * k + Math.sin(a) * r * 0.6); g.lineTo(x + Math.cos(a) * r, y - 0.2 * k + Math.sin(a) * r); g.stroke();
  }
}

/** The detail on a vehicle's boxes: glass, lights, bull bar, beacons, antenna and pennant, seams and rivets, grime,
 * art-car flames, armour plates, hazard stripes, a spare tyre. P3(u, v, z) is a point in the unit's frame (km before the
 * scale k, z up); vis(nu, nv) says whether a face with that outward normal faces the viewer. */
function details(g, px, t, e, spec, boxes, P3, vis, k, F, moving) {
  const quad = (pts, col) => fill(g, pts, col);
  // A rectangle on a box face: the face is u = const (front/back) or v = const (sides).
  const onSide = (b, sd, u0, u1, z0, z1) => { const [cx, cy, , d] = b; const v = cy + (sd * d) / 2; return [P3(u0, v, z0), P3(u1, v, z0), P3(u1, v, z1), P3(u0, v, z1)]; };
  const onEnd = (b, sd, v0, v1, z0, z1) => { const [cx, , w] = b; const u = cx + (sd * w) / 2; return [P3(u, v0, z0), P3(u, v1, z0), P3(u, v1, z1), P3(u, v0, z1)]; };
  const side = vis(0, 1) ? 1 : vis(0, -1) ? -1 : 0; // the long side we can see
  const front = vis(1, 0), back = vis(-1, 0);
  const hull = boxes[0], body = boxes[1] || boxes[0], cab = spec.cab != null ? boxes[spec.cab] : null;
  const line = (a, b2, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b2[0], b2[1]); g.stroke(); };
  // Road grime up the lower hull, darker at the wheels.
  if (side) {
    const [cx, , w, , z0, h] = hull;
    const q = onSide(hull, side, cx - w / 2, cx + w / 2, z0, z0 + h);
    const gr = g.createLinearGradient(q[0][0], q[0][1], q[3][0], q[3][1]);
    gr.addColorStop(0, "rgba(70,36,16,.55)"); gr.addColorStop(1, "rgba(70,36,16,0)");
    quad(q, gr);
  }
  // The main body's side: panel seams, a rivet row, then the faction's paint.
  if (side) {
    const [cx, , w, , z0, h] = body;
    for (let j = 1; j < 4; j++) { const u = cx - w / 2 + (w * j) / 4; line(P3(u, body[1] + (side * body[3]) / 2, z0 + h * 0.08), P3(u, body[1] + (side * body[3]) / 2, z0 + h * 0.92), "rgba(20,10,4,.45)", px * 0.8); }
    for (let j = 0; j <= 8; j++) { const p = P3(cx - w / 2 + 0.04 + (w - 0.08) * (j / 8), body[1] + (side * body[3]) / 2, z0 + h * 0.86); g.fillStyle = "rgba(255,230,200,.55)"; g.beginPath(); g.arc(p[0], p[1], px * 0.9, 0, TAU); g.fill(); }
    if (spec.flames) {
      // Art-car flames licking back from the nose, flickering at the tips.
      const v = body[1] + (side * body[3]) / 2, u1 = cx + w / 2, len = w * 0.85;
      const pts = [P3(u1, v, z0 + h * 0.15)];
      for (let j = 0; j <= 6; j++) {
        const u = u1 - (len * j) / 6, tip = j % 2 ? 0.55 + 0.12 * Math.sin(t * 9 + j + e.id) : 0.25;
        pts.push(P3(u, v, z0 + h * (0.2 + tip * 0.6)));
      }
      pts.push(P3(u1 - len, v, z0 + h * 0.2));
      fill(g, pts, "#ffb01e"); g.strokeStyle = "#c2380e"; g.lineWidth = px * 1.2; g.stroke();
      const inner = pts.map((p, j) => (j === 0 || j === pts.length - 1 ? p : [p[0], p[1] + (P3(0, 0, 0)[1] - P3(0, 0, h * 0.15)[1])]));
      fill(g, inner, "rgba(255,240,150,.8)");
    } else if (spec.plates) {
      // Bolted armour plates.
      const v = body[1] + (side * body[3]) / 2;
      for (let j = 0; j < 3; j++) {
        const u0 = cx - w / 2 + 0.03 + (w / 3) * j, u1 = u0 + w / 3 - 0.06;
        const q = [P3(u0, v, z0 + h * 0.15), P3(u1, v, z0 + h * 0.15), P3(u1, v, z0 + h * 0.75), P3(u0, v, z0 + h * 0.75)];
        fill(g, q, css(shade(body[6], 0.12))); g.strokeStyle = "rgba(10,6,4,.6)"; g.lineWidth = px * 0.8; g.stroke();
        for (const p of [q[0], q[1], q[2], q[3]]) { g.fillStyle = css(F.metal); g.beginPath(); g.arc(p[0] + (q[1][0] - q[0][0]) * 0.06, p[1] - px * 2, px * 1.1, 0, TAU); g.fill(); }
      }
    }
    // The faction mark: a trim chevron.
    const m = P3(cx - w * 0.25, body[1] + (side * body[3]) / 2, z0 + h * 0.5);
    g.strokeStyle = css(F.trim); g.lineWidth = px * 2; g.beginPath(); g.moveTo(m[0] - 0.05 * k, m[1] - 0.04 * k); g.lineTo(m[0], m[1]); g.lineTo(m[0] - 0.05 * k, m[1] + 0.04 * k); g.stroke();
  }
  // Hazard stripes along the hull's front or back edge.
  if (spec.hazard && (front || back)) {
    const sd = front ? 1 : -1, [, cy, , d, z0, h] = hull;
    const q = onEnd(hull, sd, cy - d / 2, cy + d / 2, z0, z0 + h);
    g.save(); fill(g, q, "#e8b830"); g.clip();
    g.strokeStyle = "#1a1612"; g.lineWidth = 0.04 * k;
    for (let j = -6; j < 12; j++) { const a = [q[0][0] + (q[1][0] - q[0][0]) * (j / 8), q[0][1] + (q[1][1] - q[0][1]) * (j / 8)]; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] + 0.12 * k, a[1] - 0.2 * k); g.stroke(); }
    g.restore();
  }
  if (cab) {
    const [cx, cy, w, d, z0, h] = cab;
    // Glass: the windscreen when we see the front, a rear window when we see the back; side glass on the near side.
    const glass = (q) => {
      const gr = g.createLinearGradient(q[3][0], q[3][1], q[1][0], q[1][1]);
      gr.addColorStop(0, "#2a4a62"); gr.addColorStop(0.5, "#122230"); gr.addColorStop(1, "#08121a");
      fill(g, q, gr); g.strokeStyle = "#0a0806"; g.lineWidth = px * 1.2; g.stroke();
      line([q[3][0] + (q[2][0] - q[3][0]) * 0.2, q[3][1] + (q[2][1] - q[3][1]) * 0.2], [q[0][0] + (q[1][0] - q[0][0]) * 0.45, q[0][1] + (q[1][1] - q[0][1]) * 0.45], "rgba(200,240,255,.45)", px * 1.6);
    };
    if (front) glass(onEnd(cab, 1, cy - d * 0.4, cy + d * 0.4, z0 + h * 0.5, z0 + h * 0.9));
    else if (back) glass(onEnd(cab, -1, cy - d * 0.3, cy + d * 0.3, z0 + h * 0.55, z0 + h * 0.85));
    if (side) glass(onSide(cab, side, cx - w * 0.35, cx + w * 0.35, z0 + h * 0.5, z0 + h * 0.88));
    // Headlights and a bull bar on the nose.
    if (front) {
      const [hcx, hcy, hw, hd, hz0, hh] = hull, u = hcx + hw / 2;
      for (const sv of [-1, 1]) {
        const p = P3(u, hcy + sv * hd * 0.34, hz0 + hh * 0.6);
        g.fillStyle = "#fff6c8"; g.beginPath(); g.arc(p[0], p[1], 0.035 * k, 0, TAU); g.fill();
        g.strokeStyle = "#2a2420"; g.lineWidth = px; g.stroke();
        if (moving) { g.fillStyle = "rgba(255,240,180,.18)"; g.beginPath(); g.arc(p[0], p[1], 0.09 * k, 0, TAU); g.fill(); }
      }
      if (spec.bullbar) {
        const a = P3(u + 0.06, hcy - hd * 0.45, hz0 + hh * 0.2), b2 = P3(u + 0.06, hcy + hd * 0.45, hz0 + hh * 0.2);
        const a2 = P3(u + 0.06, hcy - hd * 0.45, hz0 + hh * 1.3), b3 = P3(u + 0.06, hcy + hd * 0.45, hz0 + hh * 1.3);
        g.strokeStyle = "#3a3634"; g.lineWidth = px * 2.4;
        g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a2[0], a2[1]); g.lineTo(b3[0], b3[1]); g.lineTo(b2[0], b2[1]); g.stroke();
        for (let j = 1; j < 4; j++) { const p0 = [a[0] + (b2[0] - a[0]) * (j / 4), a[1] + (b2[1] - a[1]) * (j / 4)], p1 = [a2[0] + (b3[0] - a2[0]) * (j / 4), a2[1] + (b3[1] - a2[1]) * (j / 4)]; line(p0, p1, "#4a4644", px * 1.4); }
      }
    }
    // The roof: a flashing amber beacon, or a light bar.
    const roof = P3(cx, cy, z0 + h);
    if (spec.beacon) {
      const on = Math.sin(t * 8 + e.id) > 0;
      g.fillStyle = on ? "#ffb020" : "#7a4a10"; g.beginPath(); g.arc(roof[0], roof[1] - 0.03 * k, 0.04 * k, 0, TAU); g.fill();
      if (on) { g.fillStyle = "rgba(255,170,40,.25)"; g.beginPath(); g.arc(roof[0], roof[1] - 0.03 * k, 0.12 * k, 0, TAU); g.fill(); }
    }
    if (spec.lightbar) {
      for (let j = 0; j < 4; j++) {
        const p = P3(cx + w * 0.3, cy - d * 0.36 + (d * 0.72 * j) / 3, z0 + h + 0.03);
        const on = (Math.floor(t * 6) + j) % 4 === 0;
        g.fillStyle = on ? "#fff4b0" : "#5a5040"; g.fillRect(p[0] - 0.025 * k, p[1] - 0.02 * k, 0.05 * k, 0.04 * k);
      }
    }
    // A whip antenna that sways with the motion, a pennant in the faction trim flapping off it.
    const base = P3(cx - w * 0.4, cy - d * 0.35, z0 + h);
    const sway = (moving ? 0.12 : 0.04) * Math.sin(t * (moving ? 7 : 2) + e.id);
    const tip = [base[0] - SKEW * 0.7 * k + sway * k, base[1] - 0.7 * k];
    g.strokeStyle = "#2a2624"; g.lineWidth = px * 1.1; g.beginPath(); g.moveTo(base[0], base[1]); g.quadraticCurveTo(base[0] - SKEW * 0.35 * k, base[1] - 0.35 * k, tip[0], tip[1]); g.stroke();
    const fl = Math.sin(t * 12 + e.id) * 0.03 * k;
    fill(g, [tip, [tip[0] - 0.16 * k, tip[1] + 0.03 * k + fl], [tip[0], tip[1] + 0.09 * k]], css(F.trim));
  }
  // A spare tyre on the tail.
  if (spec.spare && back) {
    const [hcx, hcy, hw, , hz0, hh] = hull, p = P3(hcx - hw / 2 - 0.02, hcy, hz0 + hh + 0.1);
    g.fillStyle = "#16120e"; g.beginPath(); g.ellipse(p[0], p[1], 0.1 * k, 0.11 * k, 0, 0, TAU); g.fill();
    g.fillStyle = "#6a6460"; g.beginPath(); g.ellipse(p[0], p[1], 0.04 * k, 0.045 * k, 0, 0, TAU); g.fill();
  }
}

function drone(g, px, t, e, x, y, F, A, k) {
  const dir = e.dir || 0, moving = !!e.moving, shot = A.shotAge ?? 9, hit = A.hitAge ?? 9;
  const hover = (0.42 + 0.05 * Math.sin(t * 5 + e.id)) * k;
  // Shadow on the ground.
  g.fillStyle = "rgba(20,10,4,.28)"; g.beginPath(); g.ellipse(x + 0.12 * k, y + 0.06 * k, 0.32 * k, 0.16 * k, 0, 0, TAU); g.fill();
  g.save();
  g.translate(x, y - hover);
  // Lean into the direction of travel.
  if (moving) g.translate(Math.cos(dir) * 0.03 * k, Math.sin(dir) * 0.02 * k);
  const tilt = moving ? 0.25 : 0.05 * Math.sin(t * 3 + e.id);
  g.scale(k, k);
  for (const [ax, ay] of [[-0.28, -0.16], [0.28, -0.16], [-0.28, 0.16], [0.28, 0.16]]) {
    g.strokeStyle = "#3a3a42"; g.lineWidth = 0.035; g.beginPath(); g.moveTo(0, 0); g.lineTo(ax, ay); g.stroke();
    g.fillStyle = "rgba(200,200,210,.22)"; g.beginPath(); g.ellipse(ax, ay - 0.02, 0.16, 0.06, 0, 0, TAU); g.fill(); // rotor blur
    g.strokeStyle = "rgba(30,30,36,.8)"; g.lineWidth = 0.012;
    const a = t * 40 + ax * 10; g.beginPath(); g.moveTo(ax - Math.cos(a) * 0.15, ay - 0.02 - Math.sin(a) * 0.055); g.lineTo(ax + Math.cos(a) * 0.15, ay - 0.02 + Math.sin(a) * 0.055); g.stroke();
    g.strokeStyle = css(F.trim); g.lineWidth = 0.01; g.beginPath(); g.ellipse(ax, ay - 0.02, 0.16, 0.06, 0, 0, TAU); g.stroke();
  }
  g.rotate(tilt * Math.cos(dir) * 0.3);
  const bg = g.createLinearGradient(-0.15, -0.12, 0.15, 0.1);
  bg.addColorStop(0, css(shade(F.body, 0.4))); bg.addColorStop(1, css(shade(F.body, -0.3)));
  g.fillStyle = bg; g.beginPath(); g.ellipse(0, 0, 0.2, 0.12, 0, 0, TAU); g.fill();
  g.strokeStyle = INK; g.lineWidth = px / k; g.stroke();
  // Gun pod under it, the logo light blinking.
  const gx = Math.cos(dir) * 0.16, gy = 0.06 + Math.sin(dir) * 0.06;
  g.strokeStyle = "#121014"; g.lineWidth = 0.03; g.beginPath(); g.moveTo(0, 0.06); g.lineTo(gx, gy); g.stroke();
  muzzle(g, px / k, gx, gy, Math.atan2(gy - 0.06, gx), shot, 0.12);
  if (Math.floor(t * 3 + e.id) % 2) { g.fillStyle = css(F.trim); g.beginPath(); g.arc(0, -0.03, 0.035, 0, TAU); g.fill(); }
  g.restore();
}

/** A ring on the ground in the side's trim colour, so friend and foe read apart at a glance. */
function teamRing(g, px, x, y, r, F) {
  g.strokeStyle = `rgba(${F.trim.join(",")},.75)`; g.lineWidth = px * 2;
  g.beginPath(); g.ellipse(x, y, r, r * 0.42, 0, 0, TAU); g.stroke();
}

/** Draw a unit. Returns false if this type has no vector art (the caller falls back). */
/** How much of the minimum on-screen size a unit keeps: all of it from 24 px/km up, easing to 55% at the widest zoom,
 *  so zoomed far out a truck no longer outgrows the base it came from. */
const minFrac = (px) => Math.min(1, Math.max(0.55, 1 / (px * 24)));

// --- the sprite cache ---------------------------------------------------------------------------------------------------
// Drawing every unit as vector paths each frame costs too much in big fights (80 units: ~4,000 paths a frame), so each
// unit is drawn once into a small canvas per (type, faction, skin, facing, turret aim, load, animation frame, zoom
// step) and copied after that. Only the brief hit flash and the hovering drones draw live.
const CACHE_MAX = 3000;
const spriteCache = new Map(); // key → {c, R}, oldest first (LRU)
const factionIds = new WeakMap();
let factionSeq = 0;
const fid = (F) => { let n = factionIds.get(F); if (n == null) factionIds.set(F, (n = ++factionSeq)); return n; };
const bucket = (v, n) => ((Math.round((v / TAU) * n) % n) + n) % n;

/** How far each unit has walked (km, render side only): the soldiers' stride phase. */
const STRIDE = 0.34;
const walked = new Map();
function odometer(e) {
  let o = walked.get(e.id);
  if (!o) { o = { x: e.x, y: e.y, d: 0 }; walked.set(e.id, o); if (walked.size > 4000) walked.delete(walked.keys().next().value); }
  const dd = Math.hypot(e.x - o.x, e.y - o.y);
  if (dd < 3) o.d += dd; // a jump (a load, a teleport) is not a walk
  o.x = e.x; o.y = e.y;
  return o.d;
}

export function drawUnitV(g, px, t, e, x, y, F, A = {}) {
  const beast = BEASTS[e.type];
  const spec = VEH[e.type] || (beast && !beast.flies ? beast : null), kind = KIND[e.type];
  // Live only for drones (which hover): everything else comes from the cache. Muzzle flashes and tracers are drawn by
  // effects.js on top, so a firing unit loses only its little recoil kick. A hit flashes the cached copy white: drawn
  // again additively (canvas filters cost a whole offscreen layer per draw, a big battle's frame rate with them).
  const flash = (A.hitAge ?? 9) < 0.09 ? 1 - (A.hitAge ?? 9) / 0.09 : 0;
  if (!(kind || spec)) {
    drawUnitLive(g, px, t, e, x, y, F, A);
    if (flash) bloom(g, x, y, Math.max(beast ? beast.L * 0.5 : 0.35, px * 18), flash);
    return true;
  }
  // Render at the next quarter-octave of on-screen scale at or above this one, so the copy is never blurry.
  const S = 2 ** (Math.ceil(Math.log2((1 / px) * (globalThis.devicePixelRatio || 1)) * 4) / 4);
  const load = e.job ? Math.round(Math.min(1, (e.job.load || 0) / 200) * 4) : -1;
  // Moving: an animation frame, each unit keeping its own phase (soldiers: 8 frames a stride; vehicles: 12 a second).
  let frame = -1, tr = 0;
  if (e.moving) {
    // Soldiers step by the ground they cover, not by the clock, so the feet keep pace with the ground at any unit
    // speed or game speed (no sliding). One stride cycle (two steps) covers STRIDE km at nominal size; a soldier drawn
    // bigger than nominal (zoomed out) takes longer strides with it.
    if (kind) {
      const k = Math.max(1, (px * 16 * minFrac(px)) / 0.44);
      const cyc = odometer(e) / (STRIDE * k) + ((e.id % 97) * 0.37 * 3) / TAU;
      frame = Math.floor(((cyc % 1) + 1) % 1 * 8) % 8; tr = ((frame + 0.5) / 8) * (TAU / 9);
    }
    else { frame = Math.floor(t * 12 + (e.id % 97) * 0.37) % 12; tr = frame / 12; }
  }
  // A beast's bite or laser shows in its own pose (a jaw snap, a lunge): a few attack frames go in the cache too.
  const atk = beast && (A.shotAge ?? 9) < 0.5 ? Math.floor((A.shotAge ?? 9) / 0.1) : -1;
  const key = `${e.type}|${fid(F)}|${kind ? A.skin ?? 3 : 0}|${bucket(e.dir || 0, 32)}|${spec?.gun ? bucket(A.aim ?? e.dir ?? 0, 32) : 0}|${load}|${frame}|${atk}|${A.wet ? 1 : 0}|${e.cargo?.length || 0}|${S}`;
  let hit = spriteCache.get(key);
  if (hit) { spriteCache.delete(key); spriteCache.set(key, hit); } // most recently used goes last
  else {
    const pxS = 1 / S, mf = minFrac(px);
    const R = kind ? 0.6 * Math.max(1, (pxS * 16 * mf) / 0.44)
      : beast ? Math.max(beast.L * 0.62, beast.H + 0.08) * beastScale(pxS, e, beast, mf) + 0.1
      : spec.L * 1.25 * Math.max(((e.radius || 0.42) * 2.3) / spec.L, (pxS * 26 * mf) / spec.L) + 0.15;
    const c = document.createElement("canvas");
    c.width = c.height = Math.max(4, Math.ceil(2 * R * S));
    const cg = c.getContext("2d");
    cg.setTransform(S, 0, 0, S, R * S, R * S);
    drawUnitLive(cg, pxS, tr, { ...e, id: 0 }, 0, 0, F, { ...A, shotAge: atk >= 0 ? atk * 0.1 + 0.05 : 9, hitAge: 9 });
    hit = { c, R };
    spriteCache.set(key, hit);
    if (spriteCache.size > CACHE_MAX) spriteCache.delete(spriteCache.keys().next().value);
  }
  g.drawImage(hit.c, x - hit.R, y - hit.R, 2 * hit.R, 2 * hit.R);
  if (flash) {
    g.save();
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = 0.85 * flash;
    g.drawImage(hit.c, x - hit.R, y - hit.R, 2 * hit.R, 2 * hit.R);
    g.drawImage(hit.c, x - hit.R, y - hit.R, 2 * hit.R, 2 * hit.R);
    g.restore();
  }
  return true;
}

/** A white impact bloom (additive), for what is drawn live: a hit's flash without a canvas filter. */
export function bloom(g, x, y, r, a) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(255,255,255,${0.8 * a})`);
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.save();
  g.globalCompositeOperation = "lighter";
  g.fillStyle = gr;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** A beast's scale: its nominal size from the unit's footprint, never shorter on screen than its minimum. */
const beastScale = (px, e, b, mf) => Math.max(((e.radius || 0.3) * 2.6) / b.L, (px * b.minPx * mf) / b.L);

function drawUnitLive(g, px, t, e, x, y, F, A = {}) {
  const kind = KIND[e.type], mf = minFrac(px);
  const beast = BEASTS[e.type];
  if (beast) {
    const k = beastScale(px, e, beast, mf);
    teamRing(g, px, x, y + 0.02 * k, beast.L * 0.5 * k, F);
    return drawBeast(g, px, t, e, x, y, F, A, k);
  }
  if (kind) {
    // Never smaller than ~16 px tall on screen (less at the widest zoom), so a squad still reads zoomed out.
    const k = Math.max(1, (px * 16 * mf) / 0.44);
    g.save(); g.translate(x, y); g.scale(k, k);
    g.fillStyle = "rgba(20,10,4,.35)"; g.beginPath(); g.ellipse(0.05, 0.012, 0.09, 0.035, 0, 0, TAU); g.fill();
    teamRing(g, px / k, 0, 0.005, 0.11, F);
    soldier(g, px / k, t, kind, e.dir || 0, F, A.skin ?? 3, { moving: !!e.moving, shotAge: A.shotAge, hitAge: A.hitAge, seed: (e.id % 97) * 0.37 });
    g.restore();
    return true;
  }
  if (e.type === "branded_drone") { teamRing(g, px, x, y + 0.06, Math.max(0.3, px * 14), F); drone(g, px, t, e, x, y, F, A, Math.max(0.8, (px * 24 * mf) / 0.6)); return true; }
  const spec = VEH[e.type];
  if (!spec) return false;
  const nominal = ((e.radius || 0.42) * 2.3) / spec.L; // fit the art to the unit's footprint
  const k = Math.max(nominal, (px * 26 * mf) / spec.L); // never shorter than ~26 px on screen (less zoomed far out)
  teamRing(g, px, x, y + 0.04 * k, spec.L * 0.62 * k, F);
  vehicle(g, px, t, e, x, y, F, A, k);
  return true;
}

// --- deaths (played by effects.js) -------------------------------------------------------------------------------------

/** A death in progress, `age` seconds in: soldiers fall (helmet flying), vehicles burst into tumbling chunks. */
export function drawDeathV(g, px, t, d, age) {
  const F = d.F || FACTION.collective;
  if (BEASTS[d.type]) return drawBeastDeath(g, px, t, d, age, F, beastScale(px, d, BEASTS[d.type], minFrac(px)));
  if (KIND[d.type]) {
    const k = Math.max(1, (px * 16 * minFrac(px)) / 0.44);
    const fall = Math.min(1, age / 0.35), fade = age > 1.2 ? Math.max(0, 1 - (age - 1.2) / 0.8) : 1;
    if (fade <= 0) return false;
    const side = Math.cos(d.dir || 0) >= 0 ? -1 : 1; // falls backwards
    g.save(); g.globalAlpha = fade; g.translate(d.x, d.y); g.scale(k, k);
    // Thrown back a little, then down.
    g.translate(side * fall * 0.08, -Math.sin(fall * Math.PI) * 0.06);
    g.rotate(side * fall * (Math.PI / 2) * 0.95);
    soldier(g, px / k, t, KIND[d.type], d.dir || 0, F, d.skin ?? 3, { moving: false, hitAge: age < 0.1 ? 0 : 9, seed: 0 });
    g.restore();
    // The helmet pops off and spins away on an arc.
    if (KIND[d.type] !== "lobbyist" && age < 1.4) {
      const u = age / 1.4, hx = d.x + side * u * 0.5 * k, hy = d.y - 0.4 * k - (Math.sin(u * Math.PI) * 0.45 - u * 0.4) * k;
      g.save(); g.globalAlpha = fade; g.translate(hx, hy); g.rotate(age * 14);
      g.fillStyle = KIND[d.type] === "crew" ? "#e8b03a" : "#3a3634"; g.beginPath(); g.ellipse(0, 0, 0.05 * k, 0.035 * k, 0, Math.PI, 0); g.closePath(); g.fill();
      g.restore();
    }
    return true;
  }
  const spec = VEH[d.type];
  if (!spec && d.type !== "branded_drone") return false;
  if (age > 2.2) return false;
  // Chunks: hull plates, the cab, wheels, flying on arcs and spinning, then gone into the smoke.
  const k = Math.max(((d.radius || 0.42) * 2.3) / (spec?.L || 1), (px * 26 * minFrac(px)) / (spec?.L || 1));
  const n = 9;
  for (let j = 0; j < n; j++) {
    const a = rnd(d.id * 17 + j, 5) * TAU, sp = (0.4 + rnd(d.id + j, 6) * 0.9) * k;
    const up = (0.5 + rnd(d.id + j, 7)) * k;
    const tt = Math.min(age, 1.4);
    const cx = d.x + Math.cos(a) * sp * tt, cy = d.y + Math.sin(a) * sp * tt * 0.6 - (up * tt - 1.4 * tt * tt * k);
    if (age > 1.4 && cy > d.y) continue;
    const alpha = age < 1.6 ? 1 : Math.max(0, 1 - (age - 1.6) / 0.6);
    g.save(); g.globalAlpha = alpha; g.translate(cx, cy); g.rotate(age * (6 + j));
    if (j < 3 && spec && !spec.tracks) { // wheels
      g.fillStyle = "#16120e"; g.beginPath(); g.arc(0, 0, 0.09 * k, 0, TAU); g.fill();
      g.fillStyle = "#8a8480"; g.beginPath(); g.arc(0, 0, 0.025 * k, 0, TAU); g.fill();
    } else {
      const c = j % 3 ? F.body : F.dark, w = (0.1 + rnd(j, 9) * 0.14) * k;
      g.fillStyle = css(shade(c, 0.1)); g.fillRect(-w / 2, -w * 0.3, w, w * 0.6);
      g.fillStyle = css(F.trim); g.fillRect(-w / 2, -w * 0.3, w, w * 0.08);
      g.strokeStyle = INK; g.lineWidth = px; g.strokeRect(-w / 2, -w * 0.3, w, w * 0.6);
    }
    g.restore();
    // A smoke trail behind each chunk.
    if (age < 1.2) { g.fillStyle = `rgba(50,44,40,${0.35 * (1 - age / 1.2)})`; g.beginPath(); g.arc(cx - Math.cos(a) * 0.05 * k, cy + 0.04 * k, 0.05 * k, 0, TAU); g.fill(); }
  }
  return true;
}

void painter; void add; void O; void SKEW; void hull;
