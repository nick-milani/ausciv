// Battle buildings drawn in code, every one of them, in usaciv's hand made meaner (see vector.js for the language), and
// over-animated in the Neo Geo manner: furnaces breathe, cranes travel, dishes turn, fans spin, flares lick, LEDs
// chatter, flags flap; a new building rises out of its pad inside scaffolding with welding sparks; a hit flashes it
// white and shudders it; a turret kicks back when it fires.
//
//   drawBuildingV(g, px, t, type, x, y, F, anim)    x, y = the footprint's top-left (km); F = a FACTION palette;
//   anim = {aim, shotAge, hitAge, builtAge, powered}  (seconds since the last shot / hit / placement)
//   hasBuildingArt(type) → bool

import { css, shade } from "../../color.js";
import {
  FACTION, painter, add, O, SKEW, fill, poly, rnd,
  siteOffice, solarFarm, oreProcessor, gunTower,
} from "./vector.js";

const TAU = Math.PI * 2;

// --- the Collective ---------------------------------------------------------------------------------------------------

function workersCamp(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 21);
  // Three canvas domes, rust and ochre, with seams lit from the upper left.
  for (const [cx, cy, r, c] of [[x + 0.6, y + 0.75, 0.42, [176, 92, 46]], [x + 1.35, y + 0.6, 0.36, [196, 140, 70]], [x + 1.05, y + 1.35, 0.4, [150, 74, 40]]]) {
    P.shadow(cx - r, cy - r * 0.4, r * 2, r * 0.8, r * 0.9);
    const gr = g.createRadialGradient(cx - r * 0.4, cy - r * 0.9, 0, cx, cy - r * 0.3, r * 1.3);
    gr.addColorStop(0, css(shade(c, 0.35))); gr.addColorStop(1, css(shade(c, -0.35)));
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(cx, cy, r, r * 0.45, 0, 0, Math.PI); g.ellipse(cx - SKEW * r * 0.3, cy - r * 0.45, r * 0.98, r * 0.85, 0, Math.PI, 0); g.closePath(); g.fill();
    g.strokeStyle = "rgba(30,14,6,.55)"; g.lineWidth = px * 0.8; g.stroke();
    g.strokeStyle = "rgba(255,230,190,.35)";
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(cx - SKEW * r * 0.3, cy - r * 0.45, Math.abs(k) * r * 0.3 + 0.001, r * 0.85, 0, Math.PI, 0); g.stroke(); }
    // A door flap that stirs in the wind.
    const fl = Math.sin(t * 2.3 + cx) * 0.02;
    fill(g, [[cx - 0.07, cy + r * 0.42], [cx + 0.07, cy + r * 0.42], [cx + 0.05 + fl, cy + r * 0.05], [cx - 0.05 + fl, cy + r * 0.05]], "rgba(30,16,8,.85)");
  }
  // Campfire: flames that never sit still, embers rising.
  const fx = x + 1.65, fy = y + 1.55;
  g.fillStyle = "#3a2a20"; g.beginPath(); g.ellipse(fx, fy, 0.14, 0.06, 0, 0, TAU); g.fill();
  for (let k = 0; k < 3; k++) {
    const f = 0.7 + 0.3 * Math.sin(t * 13 + k * 2.1);
    g.fillStyle = k === 2 ? "rgba(255,240,170,.95)" : k ? "rgba(255,160,40,.9)" : "rgba(220,60,20,.85)";
    g.beginPath(); g.ellipse(fx + (k - 1) * 0.03, fy - 0.08 * f, 0.07 - k * 0.018, 0.13 * f - k * 0.02, Math.sin(t * 7 + k) * 0.2, 0, TAU); g.fill();
  }
  for (let k = 0; k < 4; k++) { const ph = (t * 0.8 + k / 4) % 1; g.fillStyle = `rgba(255,180,80,${1 - ph})`; g.fillRect(fx + Math.sin(t * 3 + k * 2) * 0.06, fy - 0.15 - ph * 0.45, px * 1.6, px * 1.6); }
  // Shade awning and the flag.
  P.shadow(x + 0.1, y + 1.45, 0.5, 0.35, 0.3);
  const aw = [add([x + 0.1, y + 1.45], O(0.32)), add([x + 0.6, y + 1.45], O(0.32)), add([x + 0.6, y + 1.8], O(0.28)), add([x + 0.1, y + 1.8], O(0.28))];
  fill(g, aw, "rgba(200,180,140,.9)"); g.strokeStyle = "#3a3028"; g.lineWidth = px; g.stroke();
  flag(g, px, t, x + 1.85, y + 0.25, 0.85, F.trim);
}

function machineShop(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 23);
  // The hangar: a box with an arched corrugated roof.
  P.shadow(x + 0.25, y + 0.3, 2.0, 1.4, 0.85);
  P.box(x + 0.25, y + 0.3, 2.0, 1.4, 0.45, F.dark, { topC: shade(F.dark, 0.1) });
  // Roof surface between the back and front arches (lit), ribbed.
  const ptsF = [], ptsB = [];
  for (let k = 0; k <= 20; k++) { const u = k / 20, h = 0.45 + Math.sin(Math.PI * u) * 0.45; ptsF.push(add([x + 0.25 + 2 * u, y + 1.7], O(h))); ptsB.push(add([x + 0.25 + 2 * u, y + 0.3], O(h))); }
  fill(g, ptsB.concat(ptsF.slice().reverse()), css(shade(F.metal, 0.12)));
  g.strokeStyle = "rgba(40,30,24,.35)"; g.lineWidth = px * 0.8;
  for (let k = 0; k <= 20; k += 2) { g.beginPath(); g.moveTo(ptsB[k][0], ptsB[k][1]); g.lineTo(ptsF[k][0], ptsF[k][1]); g.stroke(); }
  fill(g, ptsF.concat([add([x + 2.25, y + 1.7], O(0.45)), add([x + 0.25, y + 1.7], O(0.45))]), css(shade(F.metal, -0.08)));
  // The roller door with hazard stripes, half up, light spilling and welding sparks inside.
  const d0 = [x + 0.85, y + 1.7];
  fill(g, [d0, [d0[0] + 0.8, d0[1]], add([d0[0] + 0.8, d0[1]], O(0.55)), add(d0, O(0.55))], "#141210");
  const open = 0.3 + 0.08 * Math.sin(t * 0.7);
  fill(g, [add(d0, O(open)), add([d0[0] + 0.8, d0[1]], O(open)), add([d0[0] + 0.8, d0[1]], O(0.55)), add(d0, O(0.55))], css(shade(F.metal, -0.2)));
  P.hazard(d0[0], d0[1], 0.8, 0, 0.05, open);
  if ((t * 3) % 1 < 0.5) for (let k = 0; k < 6; k++) {
    const a = rnd(Math.floor(t * 12), k) * Math.PI - Math.PI, r = 0.05 + rnd(Math.floor(t * 12), k + 9) * 0.12;
    g.fillStyle = k % 2 ? "#fff4c0" : "#ffb040"; g.fillRect(d0[0] + 0.4 + Math.cos(a) * r, d0[1] - 0.08 + Math.sin(a) * r * 0.6, px * 1.8, px * 1.8);
  }
  // Gantry crane: its trolley runs back and forth.
  const gx = x + 2.45, gy = y + 0.25;
  g.strokeStyle = "#d8a020"; g.lineWidth = px * 2.2;
  for (const dy of [0, 1.45]) { const a = [gx, gy + dy], b = add(a, O(1.0)); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
  const top0 = add([gx, gy], O(1.0)), top1 = add([gx, gy + 1.45], O(1.0));
  g.beginPath(); g.moveTo(top0[0], top0[1]); g.lineTo(top1[0], top1[1]); g.stroke();
  const tr = (Math.sin(t * 0.6) + 1) / 2;
  const tp = [top0[0] + (top1[0] - top0[0]) * tr, top0[1] + (top1[1] - top0[1]) * tr];
  g.fillStyle = "#3a3632"; g.fillRect(tp[0] - 0.05, tp[1] - 0.02, 0.1, 0.06);
  g.strokeStyle = "#222"; g.lineWidth = px; g.beginPath(); g.moveTo(tp[0], tp[1]); g.lineTo(tp[0], tp[1] + 0.35 + Math.sin(t * 2) * 0.03); g.stroke();
  P.shadow(x + 2.55, y + 1.5, 0.3, 0.25, 0.2); P.box(x + 2.55, y + 1.5, 0.3, 0.25, 0.2, [96, 74, 50]);
  for (const k of [0, 1]) P.cylinder(x + 2.65 + k * 0.17, y + 0.4, 0.07, 0.18, [60, 70, 80]);
  g.strokeStyle = css(F.trim, 0.9); g.lineWidth = px * 1.6;
  const s0 = add([x + 0.25, y + 1.7], O(0.42)), s1 = add([x + 2.25, y + 1.7], O(0.42));
  g.beginPath(); g.moveTo(s0[0], s0[1]); g.lineTo(s1[0], s1[1]); g.stroke();
}

function rdLab(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 25);
  P.shadow(x + 0.25, y + 0.35, 1.3, 1.1, 0.7);
  const b = P.box(x + 0.25, y + 0.35, 1.3, 1.1, 0.6, [218, 214, 204]);
  for (let r = 0; r < 2; r++) for (let k = 0; k < 4; k++) { // blue windows
    const w0 = add([x + 0.32 + k * 0.3, y + 1.45], O(0.12 + r * 0.24));
    fill(g, [w0, [w0[0] + 0.2, w0[1]], add([w0[0] + 0.2, w0[1]], O(0.13)), add(w0, O(0.13))], (k + r + Math.floor(t * 0.5)) % 5 ? "rgba(40,80,120,.9)" : "rgba(140,220,255,.95)");
  }
  // Glass atrium with a glint.
  P.shadow(x + 1.45, y + 1.1, 0.45, 0.5, 0.4);
  P.box(x + 1.45, y + 1.1, 0.45, 0.5, 0.38, [120, 190, 220], { topC: [170, 230, 250] });
  // Satellite dish turning slowly on the roof, an antenna mast blinking.
  const dc = add([x + 0.6, y + 0.7], O(0.6));
  const a = t * 0.4;
  g.save(); g.translate(dc[0], dc[1] - 0.12);
  g.fillStyle = "#4a4844"; g.fillRect(-0.02, 0, 0.04, 0.12);
  g.rotate(Math.sin(a) * 0.5);
  g.fillStyle = "#e8e6e0"; g.beginPath(); g.ellipse(0, 0, 0.2 * Math.abs(Math.cos(a)) + 0.06, 0.16, 0, 0, TAU); g.fill();
  g.strokeStyle = "rgba(40,30,20,.6)"; g.lineWidth = px; g.stroke();
  g.strokeStyle = "#5a5854"; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 0.14, -0.14); g.stroke();
  g.restore();
  const am = add([x + 1.3, y + 0.5], O(0.6));
  g.strokeStyle = "#3a3632"; g.lineWidth = px * 1.4; g.beginPath(); g.moveTo(am[0], am[1]); g.lineTo(am[0] - SKEW * 0.6, am[1] - 0.6); g.stroke();
  if (Math.floor(t * 2.5) % 2) { g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(am[0] - SKEW * 0.6, am[1] - 0.6, px * 2.5, 0, TAU); g.fill(); }
  // Holographic sign: flickers like it is on a bad power supply.
  const on = Math.sin(t * 23) > -0.85;
  if (on) {
    const sg = add([x + 0.35, y + 1.45], O(0.62));
    g.fillStyle = `rgba(54,224,255,${0.35 + 0.15 * Math.sin(t * 5)})`;
    fill(g, [sg, [sg[0] + 0.7, sg[1]], add([sg[0] + 0.7, sg[1]], O(0.16)), add(sg, O(0.16))], g.fillStyle);
    g.fillStyle = "rgba(220,255,255,.9)"; label(g, "R&D", sg[0] + 0.06, sg[1] - 0.035, 0.11);
  }
  void b;
}

function batteryFab(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 27);
  P.shadow(x + 0.2, y + 0.3, 2.3, 1.1, 0.7);
  P.box(x + 0.2, y + 0.3, 2.3, 1.1, 0.5, [176, 178, 180]);
  for (let k = 0; k < 6; k++) { // saw-tooth skylights glowing green-white
    const rx = x + 0.25 + k * 0.37;
    const a = add([rx, y + 0.4], O(0.5)), b = add([rx + 0.34, y + 0.4], O(0.5)), c = add([rx + 0.34, y + 0.4], O(0.75));
    fill(g, [a, b, c], "#c8ccd0");
    fill(g, [b, c, add(c, [0, 0.85]), add(b, [0, 0.95])], `rgba(150,255,200,${0.35 + 0.1 * Math.sin(t * 2 + k)})`);
  }
  // Battery stacks out front pulsing green as they charge, row by row.
  for (let k = 0; k < 7; k++) {
    const cx = x + 0.3 + k * 0.32, cy = y + 1.65;
    P.box(cx, cy, 0.22, 0.18, 0.14, [40, 44, 48]);
    const lvl = (Math.sin(t * 1.5 - k * 0.6) + 1) / 2;
    const c0 = add([cx + 0.03, cy + 0.18], O(0.03));
    fill(g, [c0, [c0[0] + 0.16 * lvl, c0[1]], add([c0[0] + 0.16 * lvl, c0[1]], O(0.08)), add(c0, O(0.08))], "rgba(90,255,140,.95)");
  }
  // Lithium tanks and a robot arm that swings and dips.
  for (const k of [0, 1]) P.cylinder(x + 2.65, y + 0.5 + k * 0.5, 0.16, 0.55, [226, 226, 222]);
  const base = add([x + 2.6, y + 1.55], O(0.05));
  const a1 = -1.2 + Math.sin(t * 1.3) * 0.5, a2 = 0.9 + Math.sin(t * 1.3 + 1) * 0.6;
  const j1 = [base[0] + Math.cos(a1) * 0.3, base[1] + Math.sin(a1) * 0.3];
  const j2 = [j1[0] + Math.cos(a1 + a2) * 0.25, j1[1] + Math.sin(a1 + a2) * 0.25];
  g.strokeStyle = "#e8a020"; g.lineWidth = px * 4; g.lineCap = "round";
  g.beginPath(); g.moveTo(base[0], base[1]); g.lineTo(j1[0], j1[1]); g.lineTo(j2[0], j2[1]); g.stroke();
  g.strokeStyle = "#2a2622"; g.lineWidth = px * 1.2; g.stroke();
  g.fillStyle = css(F.trim); g.beginPath(); g.arc(j2[0], j2[1], px * 3, 0, TAU); g.fill();
}

function dataCentre(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 29);
  P.shadow(x + 0.2, y + 0.3, 1.6, 1.3, 0.6);
  const b = P.box(x + 0.2, y + 0.3, 1.6, 1.3, 0.5, [52, 54, 60]);
  // Racks of status LEDs chattering along the front.
  for (let r = 0; r < 3; r++) for (let k = 0; k < 14; k++) {
    const on = rnd(Math.floor(t * 9) + k * 7, r * 31 + k) > 0.45;
    if (!on) continue;
    const p = add([x + 0.27 + k * 0.105, y + 1.6], O(0.1 + r * 0.12));
    g.fillStyle = (k + r) % 3 ? "#36e0ff" : "#ff5cd0";
    g.fillRect(p[0], p[1], px * 2.2, px * 1.6);
  }
  // Rooftop fans spinning.
  for (const [fx, fy] of [[0.6, 0.7], [1.15, 0.7], [0.6, 1.15], [1.15, 1.15]]) {
    const c = add([x + fx, y + fy], O(0.5));
    g.fillStyle = "#2a2c30"; g.beginPath(); g.ellipse(c[0], c[1], 0.2, 0.12, 0, 0, TAU); g.fill();
    g.strokeStyle = "#8a8c90"; g.lineWidth = px * 1.5;
    for (let k = 0; k < 4; k++) { const a = t * 14 + (k * Math.PI) / 2; g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0] + Math.cos(a) * 0.17, c[1] + Math.sin(a) * 0.1); g.stroke(); }
    g.strokeStyle = "rgba(20,14,10,.6)"; g.lineWidth = px; g.beginPath(); g.ellipse(c[0], c[1], 0.2, 0.12, 0, 0, TAU); g.stroke();
  }
  // Chillers venting heat shimmer.
  for (let k = 0; k < 3; k++) { P.box(x + 1.55, y + 0.4 + k * 0.4, 0.3, 0.32, 0.22, [210, 214, 216]); }
  for (let k = 0; k < 3; k++) { const ph = (t * 0.7 + k / 3) % 1; g.strokeStyle = `rgba(255,255,255,${0.25 * (1 - ph)})`; g.lineWidth = px; g.beginPath(); g.moveTo(x + 1.62, y + 0.35 - ph * 0.5 + k * 0.4); g.quadraticCurveTo(x + 1.7, y + 0.3 - ph * 0.6 + k * 0.4, x + 1.78, y + 0.35 - ph * 0.5 + k * 0.4); g.stroke(); }
  void b; void F;
}

function turret(g, px, t, x, y, F, aim = 0, shotAge = 9) {
  const P = painter(g, px, t);
  P.pad(x, y, 1, 1, 31);
  const cx = x + 0.5, cy = y + 0.55;
  // Sandbag ring.
  for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU; g.fillStyle = k % 2 ? "#b49a6a" : "#a08856"; g.beginPath(); g.ellipse(cx + Math.cos(a) * 0.36, cy + Math.sin(a) * 0.2, 0.09, 0.05, a, 0, TAU); g.fill(); }
  P.shadow(cx - 0.25, cy - 0.15, 0.5, 0.3, 0.45);
  P.cylinder(cx, cy, 0.24, 0.22, [96, 98, 100]);
  P.hazard(cx - 0.24, cy - 0.12, 0.48, 0.1, 0.04);
  // The cupola turns to its target and kicks back when it fires.
  const kick = shotAge < 0.18 ? (1 - shotAge / 0.18) * 0.08 : 0;
  const pv = add([cx - Math.cos(aim) * kick, cy - Math.sin(aim) * kick * 0.55], O(0.3));
  g.fillStyle = css(shade(F.body, 0.1)); g.beginPath(); g.ellipse(pv[0], pv[1], 0.17, 0.12, 0, 0, TAU); g.fill();
  g.strokeStyle = "rgba(20,12,6,.7)"; g.lineWidth = px; g.stroke();
  g.strokeStyle = "#121010"; g.lineWidth = px * 4;
  const tip = [pv[0] + Math.cos(aim) * 0.5, pv[1] + Math.sin(aim) * 0.5 * 0.55];
  g.beginPath(); g.moveTo(pv[0], pv[1]); g.lineTo(tip[0], tip[1]); g.stroke();
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.6; g.beginPath(); g.arc(pv[0], pv[1], 0.1, Math.PI, TAU); g.stroke();
  muzzle(g, px, tip[0], tip[1], aim, shotAge, 0.22);
}

// --- the Compact (and the Deep Seam, in its colours) -----------------------------------------------------------------------

function compactHQ(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 33);
  // Marble plaza and a red carpet.
  fill(g, [add([x + 0.9, y + 1.95], O(0.045)), add([x + 1.3, y + 1.95], O(0.045)), add([x + 1.3, y + 1.3], O(0.045)), add([x + 0.9, y + 1.3], O(0.045))], "#a81c28");
  // The tower: black glass, gold trim, a window grid that glints as the light sweeps it.
  P.shadow(x + 0.6, y + 0.4, 1.0, 0.9, 1.7);
  const tw = P.box(x + 0.6, y + 0.4, 1.0, 0.9, 1.4, F.body, { topC: shade(F.body, 0.18) });
  const sweep = (t * 0.25) % 1.6 - 0.3;
  for (let r = 0; r < 9; r++) for (let k = 0; k < 6; k++) {
    const p = add([x + 0.66 + k * 0.155, y + 1.3], O(0.1 + r * 0.145));
    const lit = Math.abs(k / 6 - sweep) < 0.08 || rnd(r * 7 + k, 3) > 0.86;
    fill(g, [p, [p[0] + 0.1, p[1]], add([p[0] + 0.1, p[1]], O(0.09)), add(p, O(0.09))], lit ? "rgba(255,220,140,.9)" : "rgba(60,70,90,.7)");
  }
  g.strokeStyle = css(F.trim); g.lineWidth = px * 2;
  g.beginPath(); g.moveTo(tw.T[3][0], tw.T[3][1]); g.lineTo(tw.T[2][0], tw.T[2][1]); g.lineTo(tw.T[1][0], tw.T[1][1]); g.stroke();
  // Helipad on the roof with a blinking beacon; the gold crest over the door.
  const hp = add([x + 1.1, y + 0.85], O(1.4));
  g.strokeStyle = "rgba(255,230,160,.8)"; g.lineWidth = px * 1.4; g.beginPath(); g.ellipse(hp[0], hp[1], 0.28, 0.16, 0, 0, TAU); g.stroke();
  g.fillStyle = "rgba(255,230,160,.8)"; label(g, "H", hp[0], hp[1] + 0.07, 0.18, "center");
  if (Math.floor(t * 1.5) % 2) { g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(hp[0] + 0.3, hp[1] - 0.1, px * 2.6, 0, TAU); g.fill(); }
  const cr = add([x + 1.1, y + 1.3], O(0.42));
  g.fillStyle = css(F.trim); g.beginPath(); g.moveTo(cr[0], cr[1] - 0.12); g.lineTo(cr[0] + 0.1, cr[1]); g.lineTo(cr[0], cr[1] + 0.12); g.lineTo(cr[0] - 0.1, cr[1]); g.closePath(); g.fill();
  // Security bollards and an annexe.
  P.shadow(x + 1.9, y + 0.8, 0.8, 0.8, 0.5); P.box(x + 1.9, y + 0.8, 0.8, 0.8, 0.45, shade(F.body, 0.06));
  g.fillStyle = css(F.trim); for (let k = 0; k < 6; k++) { const p = add([x + 0.4 + k * 0.42, y + 1.9], O(0.06)); g.fillRect(p[0], p[1], px * 2.5, px * 4); }
}

function gasPlant(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 35);
  P.shadow(x + 0.25, y + 0.5, 1.15, 1.0, 0.6);
  P.box(x + 0.25, y + 0.5, 1.15, 1.0, 0.5, F.body);
  for (const [sx, sy] of [[x + 0.55, y + 0.7], [x + 1.0, y + 0.7]]) { // stacks
    const [tx, ty] = P.cylinder(sx, sy, 0.09, 0.75, [70, 66, 62], { z0: 0.5 });
    P.smoke(tx, ty - 0.03, 0.18, 0.85, sx * 10);
  }
  // Gold pipes and pressure tanks.
  g.strokeStyle = css(F.trim); g.lineWidth = px * 2.5;
  g.beginPath(); const p0 = add([x + 1.4, y + 1.2], O(0.2)); g.moveTo(p0[0], p0[1]); g.lineTo(p0[0] + 0.25, p0[1]); g.lineTo(p0[0] + 0.25, p0[1] + 0.3); g.stroke();
  for (const k of [0, 1]) P.cylinder(x + 1.7, y + 1.0 + k * 0.4, 0.13, 0.32, shade(F.trim, -0.2));
  // The gas flare: a tall pipe licking flame.
  const fp = P.cylinder(x + 1.75, y + 0.35, 0.04, 0.9, [50, 46, 44]);
  for (let k = 0; k < 4; k++) {
    const f = 0.6 + 0.4 * Math.sin(t * 17 + k * 1.7) * Math.sin(t * 5.3 + k);
    g.fillStyle = ["rgba(200,50,20,.8)", "rgba(255,120,30,.85)", "rgba(255,190,60,.9)", "rgba(255,250,200,.95)"][k];
    g.beginPath(); g.ellipse(fp[0] + Math.sin(t * 6) * 0.02, fp[1] - 0.12 * f - 0.03, 0.06 - k * 0.012, Math.max(0.01, 0.16 * f - k * 0.025), Math.sin(t * 3) * 0.2, 0, TAU); g.fill();
  }
  P.hazard(x + 0.25, y + 0.5, 1.15, 1.0, 0.06);
}

function exportTerminal(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 37);
  // The ore pile: a red cone, raked, with a dust haze.
  const ox = x + 0.75, oy = y + 1.1;
  P.shadow(ox - 0.55, oy - 0.25, 1.1, 0.5, 0.5);
  const top = add([ox, oy], O(0.62));
  fill(g, [[ox - 0.6, oy + 0.15], [ox + 0.55, oy + 0.15], top], "#b84a22");
  fill(g, [[ox + 0.05, oy + 0.18], [ox + 0.55, oy + 0.15], top], "#7a2a14");
  g.strokeStyle = "rgba(60,20,8,.5)"; g.lineWidth = px; for (let k = 1; k < 5; k++) { g.beginPath(); g.moveTo(ox - 0.6 + k * 0.12, oy + 0.15); g.lineTo(top[0], top[1]); g.stroke(); }
  // The conveyor gantry out to the ship loader, ore riding it.
  const c0 = add([x + 1.2, y + 1.2], O(0.2)), c1 = add([x + 2.8, y + 0.35], O(0.85));
  g.strokeStyle = "#1c1a1e"; g.lineWidth = px * 4; g.beginPath(); g.moveTo(c0[0], c0[1]); g.lineTo(c1[0], c1[1]); g.stroke();
  g.fillStyle = "#c8502a";
  for (let k = 0; k < 8; k++) { const u = (t * 0.35 + k / 8) % 1; g.beginPath(); g.arc(c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u - px * 2, px * 2, 0, TAU); g.fill(); }
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.5;
  for (let k = 1; k < 6; k++) { const u = k / 6, p = [c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u]; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] + SKEW * 0.1, p[1] + 0.25 + u * 0.4); g.stroke(); }
  // Containers stamped EXPORT; the control office.
  for (let k = 0; k < 3; k++) {
    P.shadow(x + 1.5 + k * 0.42, y + 1.55, 0.38, 0.22, 0.2);
    P.box(x + 1.5 + k * 0.42, y + 1.55, 0.38, 0.22, 0.2, [[150, 40, 30], [40, 80, 120], [200, 140, 40]][k]);
  }
  P.shadow(x + 2.4, y + 0.9, 0.45, 0.45, 0.5);
  const off = P.box(x + 2.4, y + 0.9, 0.45, 0.45, 0.45, F.body);
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.5; g.beginPath(); g.moveTo(off.T[3][0], off.T[3][1]); g.lineTo(off.T[2][0], off.T[2][1]); g.stroke();
}

function securityOffice(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 39);
  P.shadow(x + 0.3, y + 0.35, 1.0, 0.9, 0.7);
  const b = P.box(x + 0.3, y + 0.35, 1.0, 0.9, 0.55, shade(F.body, 0.05));
  for (let k = 0; k < 3; k++) { const p = add([x + 0.4 + k * 0.3, y + 1.25], O(0.3)); fill(g, [p, [p[0] + 0.18, p[1]], add([p[0] + 0.18, p[1]], O(0.08)), add(p, O(0.08))], `rgba(${F.trim.join(",")},.75)`); }
  // Shield emblem; a CCTV camera panning on the corner.
  const sh = add([x + 0.8, y + 1.25], O(0.47));
  g.fillStyle = css(F.trim); g.beginPath(); g.moveTo(sh[0] - 0.07, sh[1] - 0.06); g.lineTo(sh[0] + 0.07, sh[1] - 0.06); g.lineTo(sh[0] + 0.06, sh[1] + 0.03); g.lineTo(sh[0], sh[1] + 0.08); g.lineTo(sh[0] - 0.06, sh[1] + 0.03); g.closePath(); g.fill();
  const cam = b.T[2], pan = Math.sin(t * 0.9) * 0.6;
  g.strokeStyle = "#2a2a2e"; g.lineWidth = px * 3; g.beginPath(); g.moveTo(cam[0], cam[1]); g.lineTo(cam[0] + Math.cos(pan) * 0.14, cam[1] + Math.sin(pan) * 0.06); g.stroke();
  if (Math.floor(t * 2) % 2) { g.fillStyle = "#ff3a2a"; g.fillRect(cam[0] + Math.cos(pan) * 0.14, cam[1] + Math.sin(pan) * 0.06, px * 2, px * 2); }
  // The boom gate: lifts and drops as if waving traffic through.
  const gp = add([x + 1.45, y + 1.75], O(0.18));
  const lift = Math.max(0, Math.sin(t * 0.5)) * 1.2;
  g.fillStyle = "#2a2a2e"; g.fillRect(gp[0] - 0.04, gp[1] - 0.02, 0.08, 0.2);
  g.save(); g.translate(gp[0], gp[1]); g.rotate(-lift);
  for (let k = 0; k < 6; k++) { g.fillStyle = k % 2 ? "#1a1a1c" : css(F.trim); g.fillRect(-0.55 + k * 0.09, -0.02, 0.09, 0.04); }
  g.restore();
  // Razor wire and a floodlight mast.
  g.strokeStyle = "rgba(190,190,195,.7)"; g.lineWidth = px * 0.8; g.beginPath();
  for (let k = 0; k <= 30; k++) { const xx = x + 0.1 + k * 0.06, yy = y + 0.2 + Math.sin(k * 2.7) * 0.02; k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
  g.stroke();
  const m = [x + 1.75, y + 0.45];
  g.strokeStyle = "#3a3632"; g.lineWidth = px * 1.5; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(m[0] - SKEW, m[1] - 1); g.stroke();
  const lg = g.createRadialGradient(m[0] - SKEW, m[1] - 1, 0, m[0] - SKEW, m[1] - 1, 0.3);
  lg.addColorStop(0, "rgba(255,250,220,.9)"); lg.addColorStop(1, "rgba(255,250,220,0)"); g.fillStyle = lg; g.fillRect(m[0] - SKEW - 0.3, m[1] - 1.3, 0.6, 0.6);
}

function motorPool(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 41);
  P.shadow(x + 0.2, y + 0.3, 2.2, 1.0, 0.7);
  const b = P.box(x + 0.2, y + 0.3, 2.2, 1.0, 0.6, F.body);
  for (let k = 0; k < 3; k++) { // roller doors
    const d0 = [x + 0.32 + k * 0.7, y + 1.3];
    const up = 0.2 + 0.15 * Math.max(0, Math.sin(t * 0.6 + k * 2));
    fill(g, [d0, [d0[0] + 0.55, d0[1]], add([d0[0] + 0.55, d0[1]], O(0.45)), add(d0, O(0.45))], "#0e0e10");
    fill(g, [add(d0, O(up)), add([d0[0] + 0.55, d0[1]], O(up)), add([d0[0] + 0.55, d0[1]], O(0.45)), add(d0, O(0.45))], css(shade(F.body, 0.15)));
    P.hazard(d0[0], d0[1], 0.55, 0, 0.04, up);
  }
  g.strokeStyle = css(F.trim); g.lineWidth = px * 2; g.beginPath(); g.moveTo(b.T[3][0], b.T[3][1]); g.lineTo(b.T[2][0], b.T[2][1]); g.stroke();
  // A parked armoured truck idling (it shakes), a fuel bowser, tyres.
  const ix = x + 0.9 + Math.sin(t * 30) * 0.004;
  P.shadow(ix, y + 1.45, 0.6, 0.35, 0.3); P.box(ix, y + 1.45, 0.6, 0.35, 0.25, F.body); P.box(ix + 0.42, y + 1.45, 0.18, 0.35, 0.36, shade(F.body, 0.1));
  P.smoke(ix - 0.05, y + 1.55, 0.06, 0.6, 3);
  P.cylinder(x + 2.6, y + 1.55, 0.14, 0.2, [180, 60, 40]);
  for (let k = 0; k < 3; k++) { g.fillStyle = "#151210"; g.beginPath(); g.ellipse(x + 2.65, y + 0.5 + k * 0.16, 0.12, 0.06, 0, 0, TAU); g.fill(); }
}

function billboard(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 1, 43);
  const bx = x + 0.2, by = y + 0.6;
  for (const lx of [0.3, 1.3]) { g.strokeStyle = "#141216"; g.lineWidth = px * 3; g.beginPath(); g.moveTo(bx + lx, by); g.lineTo(bx + lx - SKEW * 0.6, by - 0.6); g.stroke(); }
  P.shadow(bx, by - 0.05, 1.6, 0.1, 1.2, 0.25);
  const B0 = add([bx, by], O(0.55)), B1 = add([bx + 1.6, by], O(0.55));
  const T0 = add(B0, O(0.65)), T1 = add(B1, O(0.65));
  fill(g, [B0, B1, T1, T0], "#141216");
  // The ad: a gold sunburst, a grinning mascot, PROGRESS. The floodlights stutter.
  const lit = Math.sin(t * 17) > -0.9 ? 1 : 0.4;
  const inset = (u, v) => [B0[0] + (B1[0] - B0[0]) * u + (T0[0] - B0[0]) * v, B0[1] + (B1[1] - B0[1]) * u + (T0[1] - B0[1]) * v];
  const c = inset(0.5, 0.55);
  g.save(); g.globalAlpha = lit;
  fill(g, [inset(0.04, 0.06), inset(0.96, 0.06), inset(0.96, 0.94), inset(0.04, 0.94)], css(shade(F.trim, -0.15)));
  for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU + t * 0.15; g.fillStyle = k % 2 ? "rgba(255,240,180,.5)" : "rgba(160,100,20,.35)"; g.beginPath(); g.moveTo(c[0], c[1]); g.arc(c[0], c[1], 0.6, a, a + TAU / 16); g.closePath(); g.fill(); }
  g.fillStyle = "#f2d6a0"; g.beginPath(); g.arc(c[0], c[1] - 0.05, 0.14, 0, TAU); g.fill();
  g.strokeStyle = "#2a1a08"; g.lineWidth = px * 1.4; g.beginPath(); g.arc(c[0], c[1] - 0.04, 0.08, 0.2, Math.PI - 0.2); g.stroke();
  g.fillStyle = "#2a1a08"; for (const s of [-1, 1]) { g.beginPath(); g.arc(c[0] + s * 0.05, c[1] - 0.09, px * 1.6, 0, TAU); g.fill(); }
  g.fillStyle = "#1a1208"; label(g, "PROGRESS", c[0], c[1] + 0.24, 0.13, "center");
  g.restore();
  for (const u of [0.25, 0.75]) { const p = inset(u, 1.05); g.fillStyle = "#2a2a2e"; g.fillRect(p[0] - 0.03, p[1] - 0.02, 0.06, 0.04); const lg = g.createRadialGradient(p[0], p[1], 0, p[0], p[1] + 0.2, 0.4); lg.addColorStop(0, `rgba(255,250,220,${0.5 * lit})`); lg.addColorStop(1, "rgba(255,250,220,0)"); g.fillStyle = lg; g.fillRect(p[0] - 0.4, p[1], 0.8, 0.5); }
}

function mythicCore(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 3, 45);
  const cx = x + 1.5, cy = y + 1.55;
  // Cooling towers steaming.
  for (const [tx, ty] of [[x + 0.45, y + 0.6], [x + 2.55, y + 0.6], [x + 0.45, y + 2.5]]) {
    const top = P.cylinder(tx, ty, 0.26, 0.8, [204, 204, 200]);
    P.smoke(top[0], top[1] - 0.05, 0.3, 0.2, tx * 3);
  }
  // The ring of black glass modules round a magenta core that pulses like a heart.
  P.shadow(cx - 1, cy - 0.5, 2, 1, 0.9);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    const mx = cx + Math.cos(a) * 0.85, my = cy + Math.sin(a) * 0.5;
    if (Math.sin(a) < 0) P.box(mx - 0.13, my - 0.1, 0.26, 0.2, 0.45, F.body);
  }
  const pulse = 0.75 + 0.25 * Math.sin(t * 3.2);
  const core = add([cx, cy], O(0.55));
  const cg = g.createRadialGradient(core[0], core[1], 0, core[0], core[1], 0.7);
  cg.addColorStop(0, `rgba(255,255,255,${pulse})`); cg.addColorStop(0.25, `rgba(255,80,220,${pulse})`); cg.addColorStop(1, "rgba(255,40,200,0)");
  g.fillStyle = cg; g.fillRect(core[0] - 0.7, core[1] - 0.7, 1.4, 1.4);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    const mx = cx + Math.cos(a) * 0.85, my = cy + Math.sin(a) * 0.5;
    if (Math.sin(a) >= 0) P.box(mx - 0.13, my - 0.1, 0.26, 0.2, 0.45, F.body);
  }
  // Holographic rings rotating above it.
  for (let k = 0; k < 3; k++) {
    g.strokeStyle = `rgba(54,224,255,${0.6 - k * 0.15})`; g.lineWidth = px * 1.6;
    g.beginPath(); g.ellipse(core[0], core[1] - 0.45 - k * 0.18, 0.5 + k * 0.15, 0.14 + k * 0.04, 0, t * (1 + k * 0.4), t * (1 + k * 0.4) + Math.PI * 1.4); g.stroke();
  }
}

/** Text at world scale (canvas fonts misbehave at fractional pixel sizes): `size` km tall, at (x, y). */
function label(g, s, x, y, size, align = "start") {
  g.save(); g.translate(x, y); g.scale(size / 20, size / 20);
  g.font = "bold 20px sans-serif"; g.textAlign = align; g.fillText(s, 0, 0);
  g.restore();
}

// --- shared bits -------------------------------------------------------------------------------------------------------

/** A flag on a pole at ground point (x, y), height h, flapping. */
export function flag(g, px, t, x, y, h, col) {
  const top = [x - SKEW * h, y - h];
  g.strokeStyle = "#2a2622"; g.lineWidth = px * 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(top[0], top[1]); g.stroke();
  g.beginPath(); g.moveTo(top[0], top[1]);
  for (let k = 0; k <= 6; k++) g.lineTo(top[0] + k * 0.07, top[1] + Math.sin(t * 7 + k * 0.9) * 0.03 * (k / 6));
  for (let k = 6; k >= 0; k--) g.lineTo(top[0] + k * 0.07, top[1] + 0.18 + Math.sin(t * 7 + k * 0.9 + 0.6) * 0.03 * (k / 6));
  g.fillStyle = css(col); g.fill();
}

/** A muzzle flash at (x, y) pointing along `a`, for `age` seconds after the shot: a 3-frame star, then gone. */
export function muzzle(g, px, x, y, a, age, size = 0.15) {
  if (age > 0.09) return;
  const frame = Math.floor(age * 33); // 0, 1, 2
  const s = size * [1, 1.3, 0.7][frame];
  g.save(); g.translate(x, y); g.rotate(a);
  const fl = g.createRadialGradient(0, 0, 0, 0, 0, s);
  fl.addColorStop(0, "rgba(255,255,230,1)"); fl.addColorStop(0.4, "rgba(255,210,90,.95)"); fl.addColorStop(1, "rgba(255,120,30,0)");
  g.fillStyle = fl;
  g.beginPath();
  const spikes = 7;
  for (let k = 0; k < spikes * 2; k++) {
    const ang = (k / (spikes * 2)) * TAU, r = k % 2 ? s * 0.35 : s * (k === 0 ? 1.8 : 1);
    const px2 = Math.cos(ang) * r * (Math.cos(ang) > 0 ? 1.4 : 0.6), py2 = Math.sin(ang) * r * 0.7;
    k ? g.lineTo(px2, py2) : g.moveTo(px2, py2);
  }
  g.closePath(); g.fill();
  g.restore();
}

/** The Deep Seam's Gene Vat: a bunker base, a tall glass vat of green fluid with something big and toothy turning in it,
 *  feed pipes, a smaller tank of spares, the lease's barcode on the wall. Bubbles rise; the thing in the vat twitches. */
function geneVat(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 41);
  P.shadow(x + 0.2, y + 0.8, 1.6, 0.9, 0.5);
  P.box(x + 0.2, y + 0.9, 1.6, 0.85, 0.35, F.body);
  P.hazard(x + 0.2, y + 0.9, 1.6, 0.85, 0.05);
  // The big vat: a glass cylinder on the bunker, fluid inside.
  const cx = x + 0.75, cy = y + 1.25, r = 0.42, z0 = 0.35, h = 1.25;
  const [bx, by] = add([cx, cy], O(z0)), [tx, ty] = add([cx, cy], O(z0 + h));
  g.save();
  g.beginPath(); g.ellipse(bx, by, r, r * 0.45, 0, 0, Math.PI); g.lineTo(tx - r, ty); g.ellipse(tx, ty, r, r * 0.45, 0, Math.PI, 0, true); g.closePath();
  const gr = g.createLinearGradient(bx - r, 0, bx + r, 0);
  gr.addColorStop(0, "rgba(90,255,120,.55)"); gr.addColorStop(0.4, "rgba(140,255,150,.7)"); gr.addColorStop(1, "rgba(20,110,50,.75)");
  g.fillStyle = gr; g.fill();
  g.clip();
  // The specimen: a croc-shaped silhouette, slowly turning, a red eye that blinks.
  const bob = Math.sin(t * 1.3) * 0.06, sx = (bx + tx) / 2, sy = (by + ty) / 2 + bob;
  g.save(); g.translate(sx, sy); g.rotate(-1.2 + Math.sin(t * 0.7) * 0.15);
  g.fillStyle = "rgba(10,40,20,.75)";
  g.beginPath(); g.ellipse(0, 0, 0.42, 0.11, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(0.3, -0.05); g.lineTo(0.62, -0.02); g.lineTo(0.62, 0.03); g.lineTo(0.3, 0.07); g.fill();
  g.beginPath(); g.moveTo(-0.38, 0); g.lineTo(-0.7, Math.sin(t * 2) * 0.05); g.lineTo(-0.38, 0.06); g.fill();
  for (const lx of [-0.18, 0.12]) { g.fillRect(lx, 0.06, 0.04, 0.12); g.fillRect(lx, -0.18, 0.04, 0.12); }
  if (Math.floor(t * 0.8) % 4) { g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(0.4, -0.04, 0.025, 0, Math.PI * 2); g.fill(); }
  g.restore();
  // Bubbles.
  g.fillStyle = "rgba(230,255,230,.8)";
  for (let k = 0; k < 9; k++) {
    const u = (t * 0.45 + k / 9) % 1, bxx = bx - r * 0.7 + ((k * 0.37) % 1) * r * 1.4;
    g.beginPath(); g.arc(bxx + Math.sin(u * 9 + k) * 0.02, by - u * (by - ty), 0.015 + (k % 3) * 0.008, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // Glass rim, steel bands, a highlight.
  g.strokeStyle = "rgba(220,255,230,.8)"; g.lineWidth = px * 1.5;
  g.beginPath(); g.ellipse(tx, ty, r, r * 0.45, 0, 0, Math.PI * 2); g.stroke();
  for (const u of [0.05, 0.5, 0.95]) { const yy = by + (ty - by) * u, xx = bx + (tx - bx) * u; g.strokeStyle = css(F.metal); g.lineWidth = px * 3; g.beginPath(); g.ellipse(xx, yy, r, r * 0.45, 0, 0, Math.PI); g.stroke(); }
  g.strokeStyle = "rgba(255,255,255,.4)"; g.lineWidth = 0.03; g.beginPath(); g.moveTo(bx - r * 0.6, by - 0.1); g.lineTo(tx - r * 0.6, ty + 0.15); g.stroke();
  // The cap and its feed pipes down to the spares tank.
  P.cylinder(cx, cy, r * 1.05, 0.12, F.dark, { z0: z0 + h });
  g.strokeStyle = css(F.trim); g.lineWidth = px * 3;
  const p0 = add([cx + 0.3, cy], O(z0 + h + 0.08)), p1 = add([x + 1.5, y + 1.1], O(0.9));
  g.beginPath(); g.moveTo(p0[0], p0[1]); g.quadraticCurveTo(p0[0] + 0.4, p0[1] - 0.2, p1[0], p1[1]); g.stroke();
  const [sx2, sy2] = P.cylinder(x + 1.5, y + 1.15, 0.18, 0.55, [60, 140, 80], { z0: 0.35 });
  g.fillStyle = "rgba(120,255,140,.5)"; g.beginPath(); g.ellipse(sx2, sy2, 0.16, 0.07, 0, 0, Math.PI * 2); g.fill();
  // The lease's barcode on the bunker front, and a warning light.
  const bc = add([x + 1.3, y + 1.75], O(0.27));
  g.fillStyle = "#f0ece4"; g.fillRect(bc[0], bc[1], 0.36, 0.14);
  g.fillStyle = "#120c0a"; for (let k = 0; k < 12; k++) if ((k * 7) % 3) g.fillRect(bc[0] + 0.02 + k * 0.027, bc[1] + 0.02, 0.012 + (k % 2) * 0.008, 0.1);
  if (Math.floor(t * 2) % 2) { const wl = add([x + 0.35, y + 1.7], O(0.42)); g.fillStyle = css(F.trim); g.beginPath(); g.arc(wl[0], wl[1], 0.05, 0, Math.PI * 2); g.fill(); }
}

/** Shark Net: two posts on the beach, a sagging net of orange floats strung out towards the sea, a warning sign. */
function sharkNet(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  const a = add([x + 0.25, y + 0.75], O(0)), b = add([x + 0.75, y + 0.55], O(0));
  for (const p of [a, b]) { P.cylinder(p[0], p[1], 0.05, 0.45, [110, 84, 52]); }
  // The net: a mesh from the posts out to the floats (up and to the left, over the water), bobbing.
  const bob = (k) => Math.sin(t * 2 + k) * 0.02;
  const far = [[x - 0.7, y - 0.4], [x - 0.1, y - 0.75], [x + 0.6, y - 0.7]];
  g.strokeStyle = "rgba(230,230,220,.55)"; g.lineWidth = px;
  for (let i = 0; i <= 6; i++) {
    const u = i / 6, p0 = [a[0] + (b[0] - a[0]) * u, a[1] - 0.4 + (b[1] - a[1]) * u];
    const f = far[0].map((v, k) => (u < 0.5 ? v + (far[1][k] - v) * u * 2 : far[1][k] + (far[2][k] - far[1][k]) * (u - 0.5) * 2));
    g.beginPath(); g.moveTo(p0[0], p0[1]); g.quadraticCurveTo((p0[0] + f[0]) / 2, (p0[1] + f[1]) / 2 + 0.15, f[0], f[1] + bob(i)); g.stroke();
  }
  for (let i = 0; i <= 8; i++) {
    const u = i / 8, f = far[0].map((v, k) => (u < 0.5 ? v + (far[1][k] - v) * u * 2 : far[1][k] + (far[2][k] - far[1][k]) * (u - 0.5) * 2));
    g.fillStyle = "#ff7a1a"; g.beginPath(); g.arc(f[0], f[1] + bob(i), 0.045, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(20,10,6,.6)"; g.stroke();
  }
  // The sign: a yellow diamond with a fin on it.
  const s0 = add([x + 0.55, y + 0.85], O(0.35));
  P.cylinder(x + 0.55, y + 0.85, 0.015, 0.35, [90, 90, 90]);
  g.fillStyle = "#ffd030"; g.beginPath(); g.moveTo(s0[0], s0[1] - 0.14); g.lineTo(s0[0] + 0.12, s0[1]); g.lineTo(s0[0], s0[1] + 0.14); g.lineTo(s0[0] - 0.12, s0[1]); g.closePath(); g.fill();
  g.strokeStyle = "#1a1208"; g.lineWidth = px; g.stroke();
  g.fillStyle = "#1a1208"; g.beginPath(); g.moveTo(s0[0] - 0.06, s0[1] + 0.05); g.lineTo(s0[0], s0[1] - 0.07); g.lineTo(s0[0] + 0.05, s0[1] + 0.05); g.fill();
  void F;
}

/** Buoy Mine: a rusty red sphere with horns, bobbing in the swell, a blinking light (only its owner ever sees it). */
function buoyMine(g, px, t, x, y) {
  const cx = x + 0.5, cy = y + 0.55 + Math.sin(t * 1.8 + x) * 0.03;
  g.strokeStyle = "rgba(235,250,255,.6)"; g.lineWidth = px * 1.5;
  g.beginPath(); g.ellipse(cx, y + 0.62, 0.3 + Math.sin(t * 3) * 0.03, 0.1, 0, 0, Math.PI * 2); g.stroke();
  for (let k = 0; k < 7; k++) { // horns
    const a = -Math.PI + (k / 6) * Math.PI;
    g.strokeStyle = "#3a3430"; g.lineWidth = 0.03;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * 0.16, cy - 0.12 + Math.sin(a) * 0.16); g.lineTo(cx + Math.cos(a) * 0.25, cy - 0.12 + Math.sin(a) * 0.25); g.stroke();
  }
  const gr = g.createRadialGradient(cx - 0.06, cy - 0.18, 0.02, cx, cy - 0.12, 0.2);
  gr.addColorStop(0, "#e85040"); gr.addColorStop(1, "#6a1410");
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cy - 0.12, 0.17, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "rgba(20,10,6,.8)"; g.lineWidth = px; g.stroke();
  g.fillStyle = "rgba(30,130,160,.8)"; g.fillRect(cx - 0.22, cy - 0.02, 0.44, 0.06); // the sea over its lower half
  if (Math.floor(t * 2) % 2) { g.fillStyle = "#ffe060"; g.beginPath(); g.arc(cx, cy - 0.3, 0.03, 0, Math.PI * 2); g.fill(); }
}

/** Lighthouse: a white tower in red bands on a rock, the lantern room, a beam sweeping round over the sea. */
function lighthouse(g, px, t, x, y, F) {
  const P = painter(g, px, t);
  P.pad(x, y, 1, 1, 43);
  const cx = x + 0.5, cy = y + 0.6;
  P.shadow(cx - 0.18, cy - 0.12, 0.36, 0.26, 1.6);
  const h = 1.55;
  for (let i = 0; i < 5; i++) P.cylinder(cx, cy, 0.17 - i * 0.012, h / 5, i % 2 ? [200, 40, 34] : [236, 232, 224], { z0: (i * h) / 5, cap: false });
  const [tx, ty] = P.cylinder(cx, cy, 0.13, 0.14, [40, 44, 52], { z0: h });
  g.fillStyle = "rgba(255,240,170,.95)"; g.fillRect(tx - 0.1, ty + 0.02, 0.2, 0.1);
  P.cylinder(cx, cy, 0.15, 0.05, F.body, { z0: h + 0.14 });
  // The beam: a soft wedge turning round (long to the left and right, short towards and away).
  const a = t * 1.3, len = 3.2, wid = 0.16;
  const ex = Math.cos(a) * len, ey = Math.sin(a) * len * 0.35;
  const gr = g.createLinearGradient(tx, ty + 0.07, tx + ex, ty + 0.07 + ey);
  gr.addColorStop(0, "rgba(255,245,190,.55)"); gr.addColorStop(1, "rgba(255,245,190,0)");
  g.fillStyle = gr;
  g.beginPath(); g.moveTo(tx, ty + 0.07);
  g.lineTo(tx + Math.cos(a - wid) * len, ty + 0.07 + Math.sin(a - wid) * len * 0.35);
  g.lineTo(tx + Math.cos(a + wid) * len, ty + 0.07 + Math.sin(a + wid) * len * 0.35);
  g.closePath(); g.fill();
}

const ART = {
  site_office: (g, px, t, x, y, F) => siteOffice(g, px, t, x, y, F),
  solar_farm: (g, px, t, x, y) => solarFarm(g, px, t, x, y),
  ore_processor: (g, px, t, x, y, F) => oreProcessor(g, px, t, x, y, F),
  workers_camp: workersCamp,
  machine_shop: machineShop,
  rd_lab: rdLab,
  battery_fab: batteryFab,
  data_centre: dataCentre,
  turret: (g, px, t, x, y, F, A) => turret(g, px, t, x, y, F, A.aim ?? -0.4, A.shotAge ?? 9),
  compact_hq: compactHQ,
  gas_plant: gasPlant,
  export_terminal: exportTerminal,
  security_office: securityOffice,
  motor_pool: motorPool,
  billboard,
  gene_vat: geneVat,
  shark_net: sharkNet,
  buoy_mine: buoyMine,
  lighthouse,
  gun_tower: (g, px, t, x, y, F, A) => gunTower(g, px, t, x, y, A.aim ?? 2.4, F, A.shotAge),
  mythic_core: mythicCore,
};
export const hasBuildingArt = (type) => !!ART[type];

/**
 * Draw a building with its animation state. builtAge < 1.6 s: it rises out of the pad inside scaffolding, welders
 * sparking; hitAge < 0.12 s: a white flash and a shudder; unpowered: its lights die (a dark wash).
 */
export function drawBuildingV(g, px, t, type, x, y, w, h, F, A = {}) {
  const art = ART[type];
  if (!art) return false;
  const built = A.builtAge ?? 99, hit = A.hitAge ?? 99;
  g.save();
  if (hit < 0.25) g.translate(Math.sin(hit * 90) * 0.03 * (1 - hit / 0.25), 0);
  if (built < 1.6) {
    // Construction: the art is revealed from the ground up, a scaffold cage and sparks over it.
    const p = Math.min(1, built / 1.3);
    const ease = p * p * (3 - 2 * p);
    const top = y - 1.8, bottom = y + h + 0.1;
    g.save();
    g.beginPath(); g.rect(x - 1, bottom - (bottom - top) * ease, w + 2, (bottom - top) * ease + 0.5); g.clip();
    art(g, px, t, x, y, F, A);
    g.restore();
    g.strokeStyle = `rgba(210,170,60,${1 - Math.max(0, (built - 1.2) / 0.4)})`; g.lineWidth = px * 1.2;
    for (let k = 0; k <= 4; k++) { const xx = x + (w * k) / 4; g.beginPath(); g.moveTo(xx, y + h); g.lineTo(xx - SKEW * 1.2, y + h - 1.2); g.stroke(); }
    for (let k = 1; k <= 3; k++) { const yy = y + h - k * 0.35; g.beginPath(); g.moveTo(x - SKEW * k * 0.35, yy); g.lineTo(x + w - SKEW * k * 0.35, yy); g.stroke(); }
    for (let k = 0; k < 10; k++) {
      const r = rnd(Math.floor(t * 20), k);
      g.fillStyle = k % 3 ? "#fff2b0" : "#ffa030";
      g.fillRect(x + r * w, bottom - (bottom - top) * ease + rnd(Math.floor(t * 20), k + 11) * 0.2, px * 2, px * 2);
    }
  } else {
    // A hit flashes it white; no power dims it (the building itself, not a box around it). The art drawn again over
    // itself, additively (a flash) or multiplied (dimmer): canvas filters cost an offscreen layer per draw.
    art(g, px, t, x, y, F, A);
    if (hit < 0.12 || A.powered === false) {
      g.save();
      g.globalCompositeOperation = hit < 0.12 ? "lighter" : "multiply";
      g.globalAlpha = hit < 0.12 ? 0.9 * (1 - hit / 0.12) : 0.6;
      art(g, px, t, x, y, F, A);
      if (hit < 0.12) art(g, px, t, x, y, F, A);
      g.restore();
    }
  }
  if (A.powered === false) {
    // No power: a flashing bolt over the roof.
    if (Math.floor(t * 2) % 2) {
      const c = add([x + w / 2, y + h / 2], O(1.1));
      g.fillStyle = "#ffd23a"; g.beginPath(); g.moveTo(c[0] + 0.05, c[1] - 0.16); g.lineTo(c[0] - 0.07, c[1] + 0.02); g.lineTo(c[0], c[1] + 0.02); g.lineTo(c[0] - 0.05, c[1] + 0.16); g.lineTo(c[0] + 0.08, c[1] - 0.03); g.lineTo(c[0] + 0.01, c[1] - 0.03); g.closePath(); g.fill();
      g.strokeStyle = "#000"; g.lineWidth = px; g.stroke();
    }
  }
  g.restore();
  void poly; void FACTION;
  return true;
}
