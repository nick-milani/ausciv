// The Deep Seam's beasts (Nick: "grotesque mutated animals, armed with technology", satire taken to the max): leased
// Australian wildlife, gene-edited, plated and branded. Drawn in code like every other unit, in profile (mirrored to
// face left), over-animated in the Neo Geo manner: gaits, wagging, tail swish, hover bob, a jaw snap or a lunge when
// they attack (A.shotAge), a white flash when hit (A.hitAge). Cartoon, never gore: deaths are a belly-up flop.
//
//   good_boy     Good Boy™: a gene-edited dingo in a plate vest, a glowing subscription collar with a $ tag
//   emu          Battle Emu: shaggy, helmeted, a belt-fed machine gun on its back ("undefeated since 1932")
//   drop_bear    Drop Bear: a cyborg koala in a harness under a little quadrotor, red cyber-eye, steel claws
//   croc_dozer   Croc-Dozer: a two-headed saltie in riveted plate, a steel jaw-guard on one head
//   laser_shark  SharkTank™: a great white in an aquarium on six crab legs, a mining laser on its head
// and the Deep Seam's sea craft (Portland), drawn the same way:
//   bilge_barge  Bilge Barge: a rusted landing barge on balloon tyres, a ramp, a sign; helmets show when it is loaded
//   lease_vessel Lease Vessel: an ore carrier with a deck gun and a smoking funnel, LEASED on the hull
// In the sea (A.wet) a swimmer sits low: the waterline hides its feet.
//
//   BEASTS[type] = {L, H, minPx, flies}   art length and height in km at nominal size, minimum on-screen length, hovering
//   drawBeast(g, px, t, e, x, y, F, A, k)   feet at (x, y); k = scale (1 = nominal); t loops cleanly every second

import { css, shade } from "../../color.js";

const TAU = Math.PI * 2;
const INK = "rgba(16,10,6,.9)";

export const BEASTS = {
  good_boy: { L: 0.5, H: 0.42, minPx: 18 },
  emu: { L: 0.42, H: 0.72, minPx: 18 },
  drop_bear: { L: 0.5, H: 1.0, minPx: 22, flies: true },
  croc_dozer: { L: 1.6, H: 0.5, minPx: 32 },
  laser_shark: { L: 1.2, H: 0.9, minPx: 30 },
  bilge_barge: { L: 1.3, H: 0.7, minPx: 32 },
  lease_vessel: { L: 2.6, H: 1.0, minPx: 60 },
};

/** Draw a beast; returns false for any other type. */
export function drawBeast(g, px, t, e, x, y, F, A = {}, k = 1) {
  const art = ART[e.type];
  if (!art) return false;
  const dir = e.dir || 0, flip = Math.cos(dir) < -0.05 ? -1 : 1;
  const shot = A.shotAge ?? 9, hit = A.hitAge ?? 9, moving = !!e.moving;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  // The ground shadow (flyers cast theirs from below).
  g.fillStyle = "rgba(20,10,4,.3)";
  g.beginPath(); g.ellipse(0.04, 0.01, BEASTS[e.type].L * 0.42, BEASTS[e.type].L * 0.12, 0, 0, TAU); g.fill();
  g.scale(flip, 1);
  if (hit < 0.1) g.filter = "brightness(3.2) saturate(0)";
  art(g, px / k, t, { moving, shot, F, id: e.id || 0, cargo: e.cargo?.length || 0, wet: !!A.wet, flip });
  // In the water a swimmer sits low: a band of sea over its feet, a lighter line at the surface.
  if (A.wet && !BEASTS[e.type].flies && e.type !== "lease_vessel") {
    const L = BEASTS[e.type].L, d = e.type === "laser_shark" ? 0.22 : 0.09;
    g.filter = "none";
    g.fillStyle = "rgba(30,130,160,.82)"; g.fillRect(-L * 0.6, -d, L * 1.2, d + 0.04);
    g.fillStyle = "rgba(230,250,255,.7)"; g.fillRect(-L * 0.6, -d - 0.012, L * 1.2, 0.014);
  }
  g.restore();
  return true;
}

/** A death in progress: the beast flops belly up, kicks once and fades. */
export function drawBeastDeath(g, px, t, d, age, F, k = 1) {
  const art = ART[d.type];
  if (!art) return false;
  if (age > 2) return false;
  const flip = Math.cos(d.dir || 0) < -0.05 ? -1 : 1, L = BEASTS[d.type].L;
  const u = Math.min(1, age / 0.3), fade = age > 1.3 ? Math.max(0, 1 - (age - 1.3) / 0.7) : 1;
  g.save();
  g.globalAlpha = fade;
  g.translate(d.x, d.y - Math.sin(u * Math.PI) * 0.12 * k);
  g.scale(k * flip, k);
  // Over onto its back: squash through zero, then upside down, a last twitch of the legs.
  const sy = Math.cos(u * Math.PI);
  g.translate(0, -L * 0.18);
  g.scale(1, sy || 0.001);
  g.translate(0, L * 0.18);
  if (BEASTS[d.type].flies) g.translate(0, 0.45); // a drop bear's drone cuts out: it lands first
  art(g, px / k, age < 0.9 ? age * 3 : 0, { moving: age < 0.9, shot: 9, F, id: d.id || 0, dead: true, flip });
  g.restore();
  // Little stars over it, cartoon style.
  if (age < 1.2) {
    g.fillStyle = `rgba(255,230,120,${(1 - age / 1.2).toFixed(2)})`;
    for (let j = 0; j < 3; j++) {
      const a = age * 5 + (j * TAU) / 3;
      g.beginPath(); g.arc(d.x + Math.cos(a) * 0.18 * k, d.y - L * 0.45 * k + Math.sin(a) * 0.05 * k, 0.025 * k, 0, TAU); g.fill();
    }
  }
  return true;
}

// --- helpers ------------------------------------------------------------------------------------------------------------

function ell(g, x, y, rx, ry, c, rot = 0, px = 0) {
  g.fillStyle = c; g.beginPath(); g.ellipse(x, y, Math.max(1e-4, rx), Math.max(1e-4, ry), rot, 0, TAU); g.fill();
  if (px) { g.strokeStyle = INK; g.lineWidth = px; g.stroke(); }
}
function line(g, pts, c, w) {
  g.strokeStyle = c; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
}
function shape(g, pts, c, px = 0) {
  g.fillStyle = c; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); g.fill();
  if (px) { g.strokeStyle = INK; g.lineWidth = px; g.stroke(); }
}
/** A two-joint leg from hip (x, y) to the ground (y = 0), swinging by angle a. */
function leg(g, x, y, a, c, w, knee = 1) {
  const len = -y, fx = x + Math.sin(a) * len * 0.55, kx = x + Math.sin(a) * len * 0.25 + 0.02 * knee, ky = y * 0.48;
  line(g, [[x, y], [kx, ky], [fx, 0]], c, w);
}
/** The gait phase: two strides a second (whole cycles per second, so a cached animation loops cleanly). */
const gait = (t, id, n = 2) => (t * n + (id % 7) / 7) * TAU;
/** Text that reads the right way round even on a mirrored (left-facing) unit. */
function text(g, str, x, y, size, color, flip = 1, bold = true) {
  g.save(); g.translate(x, y); g.scale(flip, 1);
  g.fillStyle = color; g.font = `${bold ? "bold " : ""}${size}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(str, 0, 0); g.restore();
}
const rivets = (g, x0, x1, y, n, px) => { g.fillStyle = "#d8cfc4"; for (let i = 0; i < n; i++) { g.beginPath(); g.arc(x0 + ((i + 0.5) / n) * (x1 - x0), y, px * 1.2, 0, TAU); g.fill(); } };

// --- the beasts (and the sea craft) --------------------------------------------------------------------------------------

const ART = {
  // Good Boy™: ginger dingo, plate vest in the faction's colours, a glowing collar with a dangling $ tag.
  good_boy(g, px, t, { moving, shot, F, id, flip }) {
    const p = gait(t, id, 3), run = moving ? 1 : 0;
    const bob = run * Math.abs(Math.sin(p)) * 0.02, lunge = shot < 0.25 ? Math.sin((shot / 0.25) * Math.PI) * 0.06 : 0;
    const fur = [196, 122, 58], furD = shade(fur, -0.25);
    g.translate(lunge, -bob);
    // Legs: far pair darker, near pair over the body.
    for (const [hx, ph] of [[-0.12, Math.PI], [0.1, 0]]) leg(g, hx, -0.16, run * Math.sin(p + ph) * 0.6, css(furD), 0.035);
    // Tail, wagging.
    const wag = Math.sin(t * TAU * 4 + id) * (moving ? 0.25 : 0.6);
    line(g, [[-0.17, -0.22], [-0.26, -0.28 - wag * 0.05], [-0.3, -0.24 - wag * 0.12]], css(fur), 0.045);
    // Body and plate vest.
    ell(g, 0, -0.22, 0.17, 0.075, css(fur), 0, px);
    ell(g, 0, -0.205, 0.17, 0.05, css(shade(fur, 0.2)));
    shape(g, [[-0.12, -0.27], [0.1, -0.28], [0.12, -0.2], [-0.13, -0.19]], css(F.body), px);
    line(g, [[-0.12, -0.2], [0.12, -0.21]], css(F.trim), 0.012);
    for (const [hx, ph] of [[-0.1, 0], [0.12, Math.PI]]) leg(g, hx, -0.16, run * Math.sin(p + ph) * 0.6, css(fur), 0.04);
    // Head: snout, pointy ears, an ember cyber-eye, the tongue out.
    g.save(); g.translate(0.17, -0.27); g.rotate(shot < 0.25 ? -0.25 : 0);
    ell(g, 0.02, 0, 0.065, 0.055, css(fur), 0, px);
    shape(g, [[0.04, -0.01], [0.15, 0.01], [0.15, 0.035], [0.04, 0.04]], css(fur), px);
    ell(g, 0.15, 0.015, 0.014, 0.012, "#1a120c");
    shape(g, [[-0.03, -0.04], [-0.01, -0.11], [0.03, -0.045]], css(furD), px);
    shape(g, [[0.02, -0.045], [0.05, -0.11], [0.07, -0.04]], css(fur), px);
    ell(g, 0.05, -0.012, 0.013, 0.013, css(F.trim)); ell(g, 0.05, -0.012, 0.006, 0.006, "#fff");
    if (shot < 0.25) { line(g, [[0.06, 0.04], [0.14, 0.06]], "#fff", 0.008); } // teeth bared
    else ell(g, 0.11, 0.05, 0.018, 0.012, "#e85a6a"); // tongue out
    g.restore();
    // The subscription collar, glowing, and its $ tag swinging.
    ell(g, 0.15, -0.255, 0.018, 0.05, css(F.trim), -0.3);
    const tag = Math.sin(t * TAU * 2 + id) * 0.02;
    ell(g, 0.15 + tag, -0.2, 0.018, 0.018, "#ffd36a", 0, px);
    text(g, "$", 0.15 + tag, -0.2, 0.026, "#5a3a00", flip);
  },

  // Battle Emu: a shaggy body, a long neck, a tiny helmet, legs like a sprinter's, a machine gun on its back.
  emu(g, px, t, { moving, shot, F, id }) {
    const p = gait(t, id, 3), run = moving ? 1 : 0;
    const bob = run * Math.abs(Math.sin(p)) * 0.025, kick = shot < 0.15 ? (1 - shot / 0.15) * 0.02 : 0;
    const feather = [70, 56, 44];
    g.translate(-kick, -bob);
    for (const ph of [0, Math.PI]) {
      const a = run * Math.sin(p + ph) * 0.7;
      line(g, [[0, -0.27], [0.03 + Math.sin(a) * 0.08, -0.14], [Math.sin(a) * 0.16, 0]], ph ? "#6a6058" : "#8a8076", 0.022);
      line(g, [[Math.sin(a) * 0.16, 0], [Math.sin(a) * 0.16 + 0.04, 0.005]], "#5a524c", 0.014);
    }
    // The shaggy body: overlapping tufts.
    ell(g, 0, -0.32, 0.15, 0.1, css(feather), 0, px);
    g.strokeStyle = css(shade(feather, 0.25)); g.lineWidth = 0.01;
    for (let i = 0; i < 9; i++) { const a = -2.6 + i * 0.35; g.beginPath(); g.moveTo(Math.cos(a) * 0.1, -0.32 + Math.sin(a) * 0.06); g.lineTo(Math.cos(a) * 0.16, -0.31 + Math.sin(a) * 0.1 + 0.03); g.stroke(); }
    // The gun mount on its back: a cradle, the box magazine, the barrel forward, an ammo belt.
    shape(g, [[-0.08, -0.4], [0.06, -0.4], [0.05, -0.44], [-0.07, -0.44]], css(F.body), px);
    g.fillStyle = css(F.metal); g.fillRect(-0.05, -0.49, 0.1, 0.05); g.strokeStyle = INK; g.lineWidth = px; g.strokeRect(-0.05, -0.49, 0.1, 0.05);
    line(g, [[0.05, -0.47], [0.2, -0.47]], "#26222a", 0.018);
    line(g, [[-0.05, -0.45], [-0.1, -0.38], [-0.08, -0.32]], "#c8a040", 0.012);
    // Neck and head, the helmet strapped on, an unimpressed eye.
    const nod = run * Math.sin(p * 2) * 0.02;
    line(g, [[0.1, -0.36], [0.14, -0.48], [0.16 + nod, -0.6]], "#7a8aa0", 0.035);
    ell(g, 0.17 + nod, -0.62, 0.035, 0.03, "#7a8aa0", 0, px);
    shape(g, [[0.2 + nod, -0.625], [0.26 + nod, -0.61], [0.2 + nod, -0.6]], "#3a3230", px);
    ell(g, 0.175 + nod, -0.63, 0.008, 0.008, "#ffd36a");
    g.fillStyle = css(F.body); g.beginPath(); g.ellipse(0.165 + nod, -0.645, 0.04, 0.025, 0, Math.PI, TAU); g.fill();
    line(g, [[0.13 + nod, -0.645], [0.2 + nod, -0.645]], css(F.trim), 0.008);
  },

  // Drop Bear: a quadrotor overhead, cables to a harness, a grey koala with fluffy ears, one red cyber-eye, steel claws.
  drop_bear(g, px, t, { moving, shot, F, id, dead }) {
    const hover = dead ? 0 : 0.5 + Math.sin(t * TAU + id) * 0.03;
    const drop = shot < 0.5 ? Math.sin((shot / 0.5) * Math.PI) * 0.22 : 0; // the drop onto its victim, and back up
    const sway = Math.sin(t * TAU * 2 + id) * (moving ? 0.06 : 0.03);
    // The drone.
    if (!dead) {
      const dy = -hover - 0.32;
      line(g, [[-0.2, dy], [0.2, dy]], "#26222a", 0.03);
      for (const ax of [-0.2, 0.2]) {
        ell(g, ax, dy - 0.02, 0.12, 0.025, "rgba(200,200,210,.3)");
        const a = t * TAU * 9 + ax * 10;
        line(g, [[ax - Math.cos(a) * 0.11, dy - 0.02], [ax + Math.cos(a) * 0.11, dy - 0.02]], "rgba(30,30,36,.85)", 0.008);
      }
      ell(g, 0, dy + 0.015, 0.07, 0.035, css(F.body), 0, px);
      if (Math.floor(t * 4) % 2) ell(g, 0.04, dy + 0.01, 0.01, 0.01, css(F.trim));
      // Cables, paid out for the drop.
      line(g, [[-0.03, dy + 0.04], [-0.04 + sway, -hover + drop - 0.12]], "#1a1a1a", 0.006);
      line(g, [[0.03, dy + 0.04], [0.04 + sway, -hover + drop - 0.12]], "#1a1a1a", 0.006);
    }
    g.save(); g.translate(sway, -hover + drop); g.rotate(sway * 0.8);
    const fur = [150, 150, 156];
    // Claws out, swiping on the attack.
    const swipe = shot < 0.5 ? Math.sin((shot / 0.5) * TAU) * 0.5 : 0;
    for (const [ax, s] of [[-0.06, -1], [0.07, 1]]) {
      g.save(); g.translate(ax, -0.02); g.rotate(0.5 * s + swipe * s);
      line(g, [[0, 0], [0.02 * s, 0.08]], css(fur), 0.035);
      for (let c = -1; c <= 1; c++) line(g, [[0.02 * s, 0.08], [0.02 * s + c * 0.012, 0.115]], "#d8dce4", 0.007);
      g.restore();
    }
    ell(g, 0, 0, 0.1, 0.11, css(fur), 0, px); // body
    ell(g, 0, 0.02, 0.06, 0.07, css(shade(fur, 0.3)));
    line(g, [[-0.09, -0.05], [0.09, -0.05]], css(F.body), 0.02); // the harness
    line(g, [[0, -0.06], [0, 0.07]], css(F.body), 0.016);
    // The head: huge fluffy ears, a big black nose, one red eye.
    for (const ex of [-0.085, 0.085]) { ell(g, ex, -0.17, 0.055, 0.05, css(fur), 0, px); ell(g, ex, -0.165, 0.03, 0.028, "#e8e4ea"); }
    ell(g, 0, -0.14, 0.085, 0.072, css(fur), 0, px);
    ell(g, 0.01, -0.12, 0.028, 0.036, "#1a1618");
    ell(g, -0.035, -0.155, 0.011, 0.011, "#120e10");
    ell(g, 0.045, -0.155, 0.017, 0.017, "#ff2a1a"); ell(g, 0.045, -0.155, 0.007, 0.007, "#fff");
    line(g, [[0.03, -0.17], [0.07, -0.17]], "#555", 0.008); // the implant's bezel
    g.restore();
  },

  // Croc-Dozer: a long armoured saltwater crocodile with two heads; the lower one wears a steel jaw-guard.
  croc_dozer(g, px, t, { moving, shot, F, id }) {
    const p = gait(t, id, 2), walk = moving ? 1 : 0;
    g.scale(1.12, 1.45); // a big, bulky beast: thicker than a real croc, the heads chunkier
    const scale = [70, 92, 46], belly = [176, 168, 112];
    const swish = Math.sin(t * TAU + id) * (moving ? 0.12 : 0.05);
    // Tail: a long taper with scutes, swishing.
    const tail = [];
    for (let i = 0; i <= 8; i++) { const u = i / 8; tail.push([-0.35 - u * 0.4, -0.12 + u * 0.06 + Math.sin(u * 2.4 + t * TAU) * swish * u]); }
    const top = tail.map(([x, y], i) => [x, y - 0.06 * (1 - i / 8)]), bot = tail.map(([x, y], i) => [x, y + 0.04 * (1 - i / 8)]).reverse();
    shape(g, [...top, ...bot], css(scale), px);
    g.fillStyle = css(shade(scale, -0.3)); for (let i = 1; i < 8; i += 1) { const [x, y] = top[i]; g.beginPath(); g.moveTo(x - 0.02, y); g.lineTo(x, y - 0.03 * (1 - i / 8)); g.lineTo(x + 0.02, y); g.fill(); }
    // Far legs.
    for (const [hx, ph] of [[-0.24, Math.PI], [0.2, 0]]) line(g, [[hx, -0.08], [hx + walk * Math.sin(p + ph) * 0.06 - 0.03, -0.02], [hx + walk * Math.sin(p + ph) * 0.08, 0]], css(shade(scale, -0.25)), 0.05);
    // The body and its armour: riveted plates in the faction colours with ember trim.
    ell(g, 0, -0.12, 0.4, 0.1, css(scale), 0, px);
    ell(g, 0, -0.07, 0.36, 0.04, css(belly));
    for (let i = 0; i < 4; i++) {
      const x0 = -0.34 + i * 0.17;
      shape(g, [[x0, -0.17], [x0 + 0.16, -0.19], [x0 + 0.16, -0.11], [x0, -0.1]], css(shade(F.body, i % 2 ? 0.06 : 0)), px);
      line(g, [[x0, -0.115], [x0 + 0.16, -0.12]], css(F.trim), 0.012);
      rivets(g, x0 + 0.02, x0 + 0.14, -0.16, 3, px);
    }
    // Near legs.
    for (const [hx, ph] of [[-0.2, 0], [0.24, Math.PI]]) line(g, [[hx, -0.07], [hx + walk * Math.sin(p + ph) * 0.06 + 0.03, -0.01], [hx + 0.04 + walk * Math.sin(p + ph) * 0.08, 0]], css(scale), 0.055);
    // Two heads on two necks: the upper bare and grinning, the lower in a steel jaw-guard. Both snap on the attack.
    const snap = shot < 0.3 ? Math.sin((shot / 0.3) * Math.PI) : 0;
    const head = (nx, ny, tilt, guard) => {
      g.save(); g.translate(nx, ny); g.rotate(tilt);
      shape(g, [[-0.04, -0.04], [0.24, -0.02], [0.26, 0], [-0.04, 0.02]], css(scale), px); // upper jaw
      g.save(); g.rotate(snap * 0.45);
      shape(g, [[-0.03, 0.0], [0.24, 0.01], [0.22, 0.035], [-0.03, 0.04]], css(belly), px); // lower jaw
      g.restore();
      g.fillStyle = "#f4f0e0"; // teeth
      for (let i = 0; i < 6; i++) { const x = 0.02 + i * 0.037; g.beginPath(); g.moveTo(x, 0.0); g.lineTo(x + 0.012, 0.018); g.lineTo(x + 0.024, 0.0); g.fill(); }
      ell(g, 0.02, -0.045, 0.022, 0.016, css(shade(scale, -0.2)), 0, px); // the eye bump
      ell(g, 0.025, -0.048, 0.008, 0.008, css(F.trim));
      if (guard) { // a steel grille over the snout
        shape(g, [[0.06, -0.035], [0.27, -0.015], [0.27, 0.03], [0.06, 0.04]], "rgba(150,148,150,.55)", px);
        for (let i = 0; i < 5; i++) line(g, [[0.08 + i * 0.04, -0.03], [0.08 + i * 0.04, 0.035]], "#8a8a90", 0.008);
        line(g, [[0.06, 0.005], [0.27, 0.005]], css(F.trim), 0.008);
      }
      g.restore();
    };
    const sway = Math.sin(t * TAU * 2 + id) * 0.02;
    head(0.36, -0.2 + sway, -0.18 - snap * 0.1, false);
    head(0.4, -0.12 - sway, 0.04 + snap * 0.05, true);
  },

  // SharkTank™: an aquarium on six jointed crab legs, a great white inside, a mining laser bolted to its head.
  laser_shark(g, px, t, { moving, shot, F, id, flip }) {
    const p = gait(t, id, 2), walk = moving ? 1 : 0;
    const bob = walk * Math.abs(Math.sin(p * 1.5)) * 0.015;
    // Six legs: alternating tripods, knees up like a crab's.
    for (let i = 0; i < 6; i++) {
      const hx = -0.36 + (i % 3) * 0.36, ph = (i % 2 ? Math.PI : 0) + (i >= 3 ? Math.PI : 0), far = i < 3;
      const a = walk * Math.sin(p + ph) * 0.12;
      const c = far ? "#4a4650" : "#6e6a74";
      const out = (i % 3) - 1; // the end legs splay outwards like a crab's
      const kx = hx + 0.1 + out * 0.12 + a, ky = -0.52 - bob, fx = hx + 0.12 + out * 0.3 + a * 1.6;
      line(g, [[hx, -0.31 - bob], [kx, ky], [fx, 0]], c, far ? 0.032 : 0.04);
      line(g, [[fx - 0.03, 0], [fx + 0.03, 0]], c, 0.02); // a pointed foot
      ell(g, kx, ky, 0.022, 0.022, css(F.trim));
    }
    g.translate(0, -bob);
    // The chassis.
    shape(g, [[-0.5, -0.28], [0.5, -0.28], [0.46, -0.34], [-0.46, -0.34]], css(F.body), px);
    line(g, [[-0.48, -0.3], [0.48, -0.3]], css(F.trim), 0.014);
    // The tank: glass, water with a wobbling surface and bubbles.
    const x0 = -0.46, x1 = 0.46, yb = -0.34, yt = -0.82;
    const surf = (x) => yt + 0.05 + Math.sin(x * 9 + t * TAU * 2) * 0.012;
    g.fillStyle = "rgba(60,180,210,.38)"; g.beginPath(); g.moveTo(x0, yb);
    for (let x = x0; x <= x1 + 1e-6; x += 0.05) g.lineTo(x, surf(x));
    g.lineTo(x1, yb); g.closePath(); g.fill();
    // The shark: grey back, white belly, a toothy grin, fins; it shifts about in the water.
    const sx = Math.sin(t * TAU + id) * 0.03, sy = -0.55 + Math.sin(t * TAU * 2 + id) * 0.012;
    g.save(); g.translate(sx, sy);
    const tailA = Math.sin(t * TAU * 3 + id) * 0.25;
    g.save(); g.translate(-0.3, 0); g.rotate(tailA);
    shape(g, [[0, 0], [-0.12, -0.1], [-0.08, 0], [-0.12, 0.08]], "#6a7480", px); g.restore();
    shape(g, [[-0.32, 0], [-0.1, -0.1], [0.2, -0.09], [0.36, -0.01], [0.2, 0.07], [-0.1, 0.06]], "#7a8490", px);
    shape(g, [[-0.25, 0.02], [0.3, 0.0], [0.2, 0.065], [-0.1, 0.06]], "#e8eaee");
    shape(g, [[-0.02, -0.095], [0.05, -0.22], [0.1, -0.09]], "#6a7480", px); // the dorsal fin, out of the water
    shape(g, [[0.02, 0.04], [-0.06, 0.13], [0.1, 0.05]], "#6a7480", px);
    const grin = shot < 0.3 ? 0.03 : 0;
    shape(g, [[0.16, 0.01], [0.34, 0.0], [0.3, 0.04 + grin], [0.16, 0.045 + grin]], "#3a1a20");
    g.fillStyle = "#fff"; for (let i = 0; i < 6; i++) { const x = 0.17 + i * 0.027; g.beginPath(); g.moveTo(x, 0.012); g.lineTo(x + 0.01, 0.03); g.lineTo(x + 0.02, 0.01); g.fill(); }
    ell(g, 0.22, -0.035, 0.014, 0.014, "#101014");
    // The laser on its head: a housing, a strap round the snout, a lens that glows when it fires.
    shape(g, [[0.06, -0.12], [0.26, -0.11], [0.26, -0.07], [0.06, -0.075]], css(F.body), px);
    line(g, [[0.14, -0.075], [0.15, 0.06]], "#2a2630", 0.012);
    const glow = shot < 0.4 ? 1 - shot / 0.4 : 0.25 + 0.15 * Math.sin(t * TAU * 2);
    ell(g, 0.27, -0.09, 0.03 + glow * 0.03, 0.03 + glow * 0.03, `rgba(255,60,40,${(0.35 * glow).toFixed(2)})`);
    ell(g, 0.27, -0.09, 0.018, 0.018, "#ff3a2a", 0, px);
    ell(g, 0.272, -0.093, 0.007, 0.007, "#fff");
    g.restore();
    // Bubbles rising.
    g.fillStyle = "rgba(220,250,255,.75)";
    for (let i = 0; i < 6; i++) { const u = (t * 0.8 + i / 6 + (id % 5) * 0.13) % 1; g.beginPath(); g.arc(x0 + 0.1 + ((i * 0.37) % 0.8), yb - 0.03 - u * 0.4, 0.008 + i * 0.002, 0, TAU); g.fill(); }
    // The glass: frame, highlights, the brand plate.
    g.strokeStyle = "rgba(200,240,255,.7)"; g.lineWidth = px * 1.5; g.strokeRect(x0, yt, x1 - x0, yb - yt);
    line(g, [[x0 + 0.06, yt + 0.04], [x0 + 0.02, yb - 0.1]], "rgba(255,255,255,.45)", 0.015);
    line(g, [[x0, yt], [x1, yt]], css(F.metal), 0.02);
    for (const x of [x0, x1]) line(g, [[x, yt], [x, yb]], css(F.metal), 0.022);
    g.fillStyle = css(F.trim); g.fillRect(-0.16, yb + 0.012, 0.32, 0.035);
    text(g, "SHARKTANK™", 0, yb + 0.03, 0.03, "#120c0a", flip);
  },

  // The Bilge Barge: a rusted box hull on three balloon tyres, a wheelhouse aft, the bow ramp; crews' helmets when loaded.
  bilge_barge(g, px, t, { moving, shot, F, id, cargo, wet, flip }) {
    const roll = Math.sin(t * TAU * (wet ? 1 : 2) + id) * (wet ? 0.025 : moving ? 0.01 : 0);
    g.rotate(roll);
    const rust = [122, 72, 42];
    if (!wet) for (const tx of [-0.42, 0, 0.4]) { // balloon tyres
      ell(g, tx, -0.13, 0.13, 0.13, "#1a1614", 0, px);
      ell(g, tx, -0.13, 0.05, 0.05, "#4a4440");
      const a = moving ? t * TAU * 2 : 0; line(g, [[tx, -0.13], [tx + Math.cos(a) * 0.11, -0.13 + Math.sin(a) * 0.11]], "#3a3430", 0.015);
    }
    // Hull, rust streaks, a waterline stripe.
    shape(g, [[-0.62, -0.2], [0.5, -0.2], [0.62, -0.42], [-0.62, -0.42]], css(rust), px);
    g.strokeStyle = "rgba(60,30,14,.6)"; g.lineWidth = 0.012;
    for (let i = 0; i < 7; i++) { const x = -0.55 + i * 0.16; g.beginPath(); g.moveTo(x, -0.41); g.lineTo(x + 0.02, -0.25 - (i % 3) * 0.03); g.stroke(); }
    line(g, [[-0.62, -0.24], [0.52, -0.24]], css(F.trim), 0.02);
    // The bow ramp, raised (it drops while unloading would need state; it bobs instead).
    shape(g, [[0.5, -0.2], [0.62, -0.42], [0.66, -0.56], [0.56, -0.34]], css(shade(rust, -0.15)), px);
    // The wheelhouse aft, the sign on its side, a beacon.
    shape(g, [[-0.6, -0.42], [-0.3, -0.42], [-0.3, -0.66], [-0.58, -0.66]], css(F.body), px);
    g.fillStyle = "rgba(160,220,240,.7)"; g.fillRect(-0.55, -0.63, 0.2, 0.07);
    g.fillStyle = "#f0e8d0"; g.fillRect(-0.2, -0.41, 0.5, 0.1);
    text(g, "NOW BOARDING", 0.05, -0.375, 0.042, "#1a1210", flip);
    text(g, "GROUP EXPENDABLE", 0.05, -0.335, 0.03, "#1a1210", flip, false);
    if (Math.floor(t * 3) % 2) ell(g, -0.45, -0.7, 0.03, 0.03, css(F.trim));
    // The pintle gun.
    line(g, [[0.2, -0.42], [0.2, -0.5], [0.42 + (shot < 0.15 ? -0.02 : 0), -0.5]], "#26222a", 0.02);
    // Helmets of whoever is aboard.
    for (let i = 0; i < Math.min(6, cargo); i++) {
      const hx = -0.2 + (i % 3) * 0.16, hy = -0.46 - Math.floor(i / 3) * 0.03;
      g.fillStyle = "#3a3634"; g.beginPath(); g.ellipse(hx, hy, 0.05, 0.035, 0, Math.PI, TAU); g.fill();
    }
  },

  // The Lease Vessel: a long ore carrier, ore heaped in its holds, bridge and funnel aft, a deck gun forward.
  lease_vessel(g, px, t, { shot, F, id, flip }) {
    const pitch = Math.sin(t * TAU * 0.5 + id) * 0.012;
    g.rotate(pitch);
    const hull = [44, 40, 44];
    shape(g, [[-1.3, -0.1], [1.15, -0.1], [1.35, -0.42], [-1.3, -0.42]], css(hull), px); // hull
    shape(g, [[-1.3, -0.1], [1.15, -0.1], [1.2, -0.18], [-1.3, -0.18]], "#8a2018"); // red below the waterline
    line(g, [[-1.3, -0.42], [1.35, -0.42]], css(F.trim), 0.02);
    text(g, "LEASED", -0.1, -0.29, 0.11, "#e8e0d0", flip);
    // Ore heaped in the holds.
    for (const hx of [-0.3, 0.15, 0.6]) shape(g, [[hx - 0.2, -0.42], [hx + 0.2, -0.42], [hx + 0.05, -0.56], [hx - 0.08, -0.55]], "#b84a22", px);
    // Bridge and funnel aft, the funnel's ember band, smoke.
    shape(g, [[-1.25, -0.42], [-0.75, -0.42], [-0.78, -0.78], [-1.2, -0.78]], "#d8d4cc", px);
    for (let i = 0; i < 3; i++) { g.fillStyle = "rgba(40,60,80,.85)"; g.fillRect(-1.18 + i * 0.14, -0.72, 0.1, 0.06); }
    shape(g, [[-1.12, -0.78], [-0.92, -0.78], [-0.95, -1.02], [-1.1, -1.02]], css(F.body), px);
    line(g, [[-1.11, -0.92], [-0.94, -0.92]], css(F.trim), 0.03);
    for (let i = 0; i < 4; i++) { const u = (t * 0.5 + i / 4) % 1; ell(g, -1.02 - u * 0.35, -1.06 - u * 0.4, 0.06 + u * 0.12, 0.05 + u * 0.1, `rgba(40,36,36,${(0.55 * (1 - u)).toFixed(2)})`); }
    // A crane between the holds.
    line(g, [[0.38, -0.42], [0.38, -0.85], [0.75, -0.6]], "#c8a040", 0.022);
    // The deck gun forward: a turret, the barrel kicking back when it fires.
    const kick = shot < 0.25 ? (1 - shot / 0.25) * 0.08 : 0;
    ell(g, 1.0, -0.47, 0.11, 0.07, css(F.body), 0, px);
    line(g, [[1.02, -0.5], [1.35 - kick, -0.58]], "#1e1a1e", 0.04);
    if (shot < 0.12) ell(g, 1.4, -0.59, 0.08, 0.06, "rgba(255,200,90,.9)");
  },
};

