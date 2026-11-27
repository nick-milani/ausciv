// Battle art drawn in code, in usaciv's hand but meaner (style sample, web/dev/style.html). Everything is vector, so it
// stays crisp at any zoom, and it animates for free. The language, from usaciv's city art: boxes with a lit top, a
// half-lit front (south) face and a shaded east face; a thin dark outline and a pale highlight on the lit edges; one
// soft cast shadow to the lower right (light from the upper left). "Meaner": scorched rust and ochre, soot, welded
// plate, hazard stripes, rivets, glowing vents, razor wire; the Collective's cyan, the Compact's gold.
//
// Units of measure: 1 = 1 km (one battle cell). Heights are drawn as a straight-on oblique: a point at height h sits
// at (x − 0.2h, y − h), so the south and east walls show.

import { css, shade, mix } from "../../color.js";

export const SKIN = [[59, 34, 25], [90, 52, 34], [122, 74, 46], [156, 100, 64], [180, 122, 82], [201, 143, 101], [220, 165, 125], [236, 193, 154]];
export const FACTION = {
  // The Collective: sky-blue paint and cyan trim, so they pop off the red dirt and never read as the ember-trimmed enemy.
  collective: { body: [38, 112, 168], dark: [18, 52, 84], light: [120, 182, 228], trim: [64, 232, 255], metal: [150, 148, 144], cloth: [44, 104, 150] },
  compact: { body: [38, 38, 46], dark: [16, 16, 20], light: [92, 92, 104], trim: [224, 176, 64], metal: [176, 150, 90], cloth: [30, 30, 36] },
  // The Deep Seam: the Compact's hardliners, soot-black with ember trim.
  deepseam: { body: [30, 26, 28], dark: [10, 8, 10], light: [70, 60, 62], trim: [255, 64, 40], metal: [110, 96, 88], cloth: [26, 22, 24] },
};
export const factionOf = (name) => FACTION[name] || FACTION.collective;
export const SKEW = 0.2;
export const O = (h) => [-SKEW * h, -h];
export const add = (p, q) => [p[0] + q[0], p[1] + q[1]];

export function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1]);
  g.closePath();
}
export function fill(g, pts, style) { poly(g, pts); g.fillStyle = style; g.fill(); }
export function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let k = p.length - 1; k >= 0; k--) { const q = p[k]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
export const rnd = (i, s = 0) => { let h = Math.imul(i + 1, 2654435761) ^ Math.imul(s + 7, 40503); h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

/** The painter: a context in world units, `px` = one css pixel in km (for hairlines), t = seconds. */
export function painter(g, px, t = 0) {
  const P = {
    g, px, t,
    /** Cast shadow of a w×d footprint at (x, y) rising h (one soft fill, to the lower right). */
    shadow(x, y, w, d, h, a = 0.32) {
      const F = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
      fill(g, hull(F.concat(F.map((p) => [p[0] + h * 0.55, p[1] + h * 0.3]))), `rgba(20,10,4,${a})`);
    },
    /** A box: footprint w×d at (x, y), from z0 up to z0 + h, colour c [r,g,b]. Returns its top corners. */
    box(x, y, w, d, h, c, { z0 = 0, outline = true, topC = null } = {}) {
      const F = [[x, y], [x + w, y], [x + w, y + d], [x, y + d]].map((p) => add(p, O(z0)));
      const T = F.map((p) => add(p, O(h)));
      const [NW, NE, SE, SW] = F, [tNW, tNE, tSE, tSW] = T;
      // South face: half lit, a little darker at the foot.
      const gs = g.createLinearGradient(0, tSW[1], 0, SW[1]);
      gs.addColorStop(0, css(shade(c, 0.04)));
      gs.addColorStop(1, css(shade(c, -0.16)));
      fill(g, [SW, SE, tSE, tSW], gs);
      fill(g, [SE, NE, tNE, tSE], css(shade(c, -0.36))); // east face: shaded
      fill(g, T, css(topC || shade(c, 0.2))); // top: lit
      if (outline) {
        g.lineJoin = "round";
        g.beginPath(); g.moveTo(tSW[0], tSW[1]); g.lineTo(tSE[0], tSE[1]); g.lineTo(tNE[0], tNE[1]);
        g.moveTo(tSE[0], tSE[1]); g.lineTo(SE[0], SE[1]);
        g.strokeStyle = "rgba(255,240,215,.38)"; g.lineWidth = px * 0.8; g.stroke();
        poly(g, [SW, tSW, tNW, tNE, NE, SE]);
        g.strokeStyle = "rgba(20,12,6,.6)"; g.lineWidth = px * 0.8; g.stroke();
      }
      return { T, F, z: z0 + h };
    },
    /** Hazard stripes along the foot of a south face. */
    hazard(x, y, w, d, hh, z0 = 0) {
      const n = Math.max(3, Math.round(w / 0.12));
      for (let k = 0; k < n; k++) {
        const a = x + (k / n) * w, b = x + ((k + 1) / n) * w;
        const S0 = add([a, y + d], O(z0)), S1 = add([b, y + d], O(z0));
        fill(g, [S0, S1, add(S1, O(hh)), add(S0, O(hh))], k % 2 ? "#1c1814" : "#e8b830");
      }
    },
    /** Rivets along a line. */
    rivets(x0, y0, x1, y1, n, c = "rgba(255,230,200,.55)") {
      g.fillStyle = c;
      for (let k = 0; k <= n; k++) { g.beginPath(); g.arc(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, px * 0.9, 0, Math.PI * 2); g.fill(); }
    },
    /** A vertical cylinder (tank, silo, chimney) at ground point (x, y), radius r, height h. */
    cylinder(x, y, r, h, c, { z0 = 0, cap = true } = {}) {
      const ry = r * 0.45;
      const [bx, by] = add([x, y], O(z0)), [tx, ty] = add([x, y], O(z0 + h));
      const gr = g.createLinearGradient(bx - r, 0, bx + r, 0);
      gr.addColorStop(0, css(shade(c, 0.12))); gr.addColorStop(0.35, css(shade(c, 0.22))); gr.addColorStop(1, css(shade(c, -0.42)));
      g.beginPath();
      g.ellipse(bx, by, r, ry, 0, 0, Math.PI);
      g.lineTo(tx - r, ty);
      g.ellipse(tx, ty, r, ry, 0, Math.PI, 0, true);
      g.closePath();
      g.fillStyle = gr; g.fill();
      g.strokeStyle = "rgba(20,12,6,.6)"; g.lineWidth = px * 0.8; g.stroke();
      if (cap) {
        g.beginPath(); g.ellipse(tx, ty, r, ry, 0, 0, Math.PI * 2);
        g.fillStyle = css(shade(c, 0.28)); g.fill(); g.stroke();
      }
      return [tx, ty];
    },
    /** Rising smoke from (x, y) (world, already lifted): soft puffs drifting east. */
    smoke(x, y, s = 0.25, dark = 0.5, seed = 0) {
      for (let k = 0; k < 6; k++) {
        const ph = (t * 0.35 + k / 6 + rnd(seed, k) * 0.1) % 1;
        const r = s * (0.25 + ph * 0.9);
        g.fillStyle = `rgba(${60 + 40 * (1 - dark)},${56 + 40 * (1 - dark)},${54 + 40 * (1 - dark)},${0.5 * (1 - ph)})`;
        g.beginPath(); g.arc(x + ph * s * 2.2 + Math.sin(t + k) * s * 0.15, y - ph * s * 3.2, r, 0, Math.PI * 2); g.fill();
      }
    },
    /** A concrete pad with cracks, oil stains and a kerb (the lot every building sits on). */
    pad(x, y, w, d, seed = 1) {
      P.shadow(x, y, w, d, 0.04, 0.2);
      P.box(x, y, w, d, 0.04, [150, 140, 124], { topC: [176, 166, 148] });
      g.strokeStyle = "rgba(60,48,36,.35)"; g.lineWidth = px * 0.7;
      const top = (u, v) => add([x + u * w, y + v * d], O(0.04));
      for (let k = 0; k < 5; k++) { // cracks
        let [cx, cy] = top(rnd(seed, k), rnd(seed, k + 9));
        g.beginPath(); g.moveTo(cx, cy);
        for (let j = 0; j < 4; j++) { cx += (rnd(seed, k * 7 + j) - 0.5) * 0.25; cy += (rnd(seed, k * 5 + j) - 0.3) * 0.2; g.lineTo(cx, cy); }
        g.stroke();
      }
      for (let k = 0; k < 3; k++) { // oil
        const [ox, oy] = top(0.15 + rnd(seed, k + 30) * 0.7, 0.2 + rnd(seed, k + 40) * 0.6);
        g.fillStyle = "rgba(30,22,16,.22)"; g.beginPath(); g.ellipse(ox, oy, 0.12 + rnd(seed, k) * 0.12, 0.06, 0.3, 0, Math.PI * 2); g.fill();
      }
    },
  };
  return P;
}

// --- buildings (footprint origin = top-left cell corner) --------------------------------------------------------------

export function siteOffice(g, px, t, x, y, F = FACTION.collective) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 3);
  // Prefab command block with a welded skirt.
  P.shadow(x + 1.55, y + 0.55, 1.2, 1.1, 0.55);
  const blk = P.box(x + 1.55, y + 0.55, 1.2, 1.1, 0.5, [190, 176, 150]);
  P.hazard(x + 1.55, y + 0.55, 1.2, 1.1, 0.07);
  // Windows (dark glass with a cyan glow behind), and a door.
  for (let k = 0; k < 4; k++) {
    const wx = x + 1.62 + k * 0.28, b = add([wx, y + 1.65], O(0.2));
    fill(g, [b, add(b, [0.18, 0]), add(b, [0.18 - SKEW * 0.16, -0.16]), add(b, [-SKEW * 0.16, -0.16])], k === 1 ? "rgba(54,224,255,.85)" : "rgba(30,40,52,.9)");
  }
  P.rivets(blk.T[3][0], blk.T[3][1] + 0.02, blk.T[2][0], blk.T[2][1] + 0.02, 8);
  // The geodesic dome: facets lit from the upper left, a cyan seam.
  const cx = x + 0.85, cy = y + 1.05, R = 0.68;
  P.shadow(cx - R, cy - R * 0.5, R * 2, R, 0.7);
  for (let ring = 0; ring < 4; ring++) {
    const a0 = (ring / 4) * (Math.PI / 2), a1 = ((ring + 1) / 4) * (Math.PI / 2);
    for (let k = 0; k < 8; k++) {
      const b0 = Math.PI + (k / 8) * Math.PI, b1 = Math.PI + ((k + 1) / 8) * Math.PI;
      const pt = (a, b) => [cx + Math.cos(b) * Math.cos(a) * R - SKEW * Math.sin(a) * R, cy - Math.sin(a) * R * 0.95 + Math.sin(b) * Math.cos(a) * R * -0.45];
      const pts = [pt(a0, b0), pt(a0, b1), pt(a1, b1), pt(a1, b0)];
      const lit = 0.32 - (k / 8) * 0.6 + ring * 0.08;
      fill(g, pts, css(shade([206, 200, 186], lit)));
      g.strokeStyle = "rgba(40,30,20,.45)"; g.lineWidth = px * 0.7; g.stroke();
    }
  }
  g.strokeStyle = css(F.trim, 0.9); g.lineWidth = px * 1.4;
  g.beginPath(); g.ellipse(cx - SKEW * 0.2, cy - 0.2, R * 0.98, R * 0.42, 0, Math.PI * 0.05, Math.PI * 0.95); g.stroke();
  // Radio mast with a blinking light, and a flag that flaps.
  const mx = x + 2.55, my = y + 0.6;
  g.strokeStyle = "#3a3632"; g.lineWidth = px * 1.4;
  g.beginPath(); g.moveTo(mx, my); g.lineTo(mx - SKEW * 1.3, my - 1.3); g.stroke();
  for (let k = 1; k < 6; k++) { const yy = my - k * 0.22, xx = mx - SKEW * k * 0.22; g.beginPath(); g.moveTo(xx - 0.06, yy); g.lineTo(xx + 0.06, yy - 0.08); g.stroke(); }
  if (Math.floor(t * 2) % 2) { g.fillStyle = "#ff3a2a"; g.beginPath(); g.arc(mx - SKEW * 1.3, my - 1.3, px * 2.5, 0, Math.PI * 2); g.fill(); }
  const fx = x + 0.25, fy = y + 0.35, top = [fx - SKEW * 0.9, fy - 0.9];
  g.strokeStyle = "#2a2622"; g.lineWidth = px * 1.2; g.beginPath(); g.moveTo(fx, fy); g.lineTo(top[0], top[1]); g.stroke();
  g.beginPath(); g.moveTo(top[0], top[1]);
  for (let k = 0; k <= 6; k++) g.lineTo(top[0] + k * 0.07, top[1] + Math.sin(t * 6 + k) * 0.025);
  for (let k = 6; k >= 0; k--) g.lineTo(top[0] + k * 0.07, top[1] + 0.18 + Math.sin(t * 6 + k + 0.5) * 0.025);
  g.fillStyle = css(F.trim); g.fill();
  // Crates and a fuel drum on the pad.
  P.shadow(x + 2.6, y + 1.6, 0.25, 0.22, 0.2); P.box(x + 2.6, y + 1.6, 0.25, 0.22, 0.2, [120, 92, 58]);
  P.cylinder(x + 0.35, y + 1.75, 0.09, 0.2, [150, 40, 30]);
}

export function solarFarm(g, px, t, x, y) {
  const P = painter(g, px, t);
  P.pad(x, y, 2, 2, 7);
  for (let row = 0; row < 3; row++) {
    const ry = y + 0.25 + row * 0.55;
    for (let k = 0; k < 2; k++) {
      const rx = x + 0.15 + k * 0.85;
      P.shadow(rx, ry, 0.78, 0.36, 0.25, 0.25);
      // Tilted panel: the north edge raised, a steel frame, a cell grid and a sun glint sliding across.
      const A = [rx, ry + 0.36], B = [rx + 0.78, ry + 0.36], C = add([rx + 0.78, ry], O(0.28)), D = add([rx, ry], O(0.28));
      fill(g, [A, B, C, D], "#1c2a44");
      g.strokeStyle = "#8a9098"; g.lineWidth = px * 1; g.stroke();
      g.strokeStyle = "rgba(120,160,210,.35)"; g.lineWidth = px * 0.6;
      for (let c = 1; c < 6; c++) { const u = c / 6; g.beginPath(); g.moveTo(A[0] + (B[0] - A[0]) * u, A[1]); g.lineTo(D[0] + (C[0] - D[0]) * u, D[1]); g.stroke(); }
      for (let c = 1; c < 3; c++) { const v = c / 3; g.beginPath(); g.moveTo(A[0] + (D[0] - A[0]) * v, A[1] + (D[1] - A[1]) * v); g.lineTo(B[0] + (C[0] - B[0]) * v, B[1] + (C[1] - B[1]) * v); g.stroke(); }
      const gl = ((t * 0.25 + row * 0.3 + k * 0.17) % 1.6) - 0.3;
      if (gl > 0 && gl < 1) {
        const gx = A[0] + (B[0] - A[0]) * gl;
        const grd = g.createLinearGradient(gx - 0.1, 0, gx + 0.1, 0);
        grd.addColorStop(0, "rgba(160,240,255,0)"); grd.addColorStop(0.5, "rgba(190,250,255,.55)"); grd.addColorStop(1, "rgba(160,240,255,0)");
        fill(g, [A, B, C, D], grd);
      }
    }
  }
  P.shadow(x + 1.62, y + 1.55, 0.28, 0.25, 0.3); P.box(x + 1.62, y + 1.55, 0.28, 0.25, 0.3, [130, 136, 140]);
  P.hazard(x + 1.62, y + 1.55, 0.28, 0.25, 0.05);
}

export function oreProcessor(g, px, t, x, y, F = FACTION.collective) {
  const P = painter(g, px, t);
  P.pad(x, y, 3, 2, 11);
  // Silos.
  for (const [sx, sy] of [[x + 2.45, y + 0.6], [x + 2.45, y + 1.3]]) { P.shadow(sx - 0.25, sy - 0.12, 0.5, 0.25, 0.9); P.cylinder(sx, sy, 0.24, 0.9, [176, 178, 176]); }
  // The smelter shed: rust corrugation, a saw-tooth roof, a glowing furnace mouth.
  P.shadow(x + 0.3, y + 0.35, 1.8, 1.25, 0.75);
  const shed = P.box(x + 0.3, y + 0.35, 1.8, 1.25, 0.6, F.body, { topC: shade(F.body, 0.12) });
  g.strokeStyle = "rgba(40,16,6,.35)"; g.lineWidth = px * 0.7;
  for (let k = 1; k < 18; k++) { const a = add([x + 0.3 + k * 0.1, y + 1.6], [0, 0]); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] - SKEW * 0.6, a[1] - 0.6); g.stroke(); }
  for (let k = 0; k < 4; k++) { // saw-tooth roof
    const rx = x + 0.35 + k * 0.44;
    const a = add([rx, y + 0.45], O(0.6)), b = add([rx + 0.4, y + 0.45], O(0.6)), c = add([rx + 0.4, y + 0.45], O(0.85)), d = add([rx, y + 1.45], O(0.6));
    fill(g, [a, b, c], css(shade(F.body, 0.28)));
    fill(g, [b, c, add(c, [0, 0.9]), add(b, [0, 1])], "rgba(54,224,255,.35)");
    void d;
  }
  const glow = 0.7 + 0.3 * Math.sin(t * 9) * Math.sin(t * 3.7);
  const m = add([x + 0.8, y + 1.6], [0, 0]);
  fill(g, [m, add(m, [0.5, 0]), add(m, [0.5 - SKEW * 0.32, -0.32]), add(m, [-SKEW * 0.32, -0.32])], `rgba(255,${120 + 80 * glow},40,1)`);
  const rg = g.createRadialGradient(m[0] + 0.2, m[1] - 0.1, 0, m[0] + 0.2, m[1] - 0.1, 0.7);
  rg.addColorStop(0, `rgba(255,150,40,${0.45 * glow})`); rg.addColorStop(1, "rgba(255,120,30,0)");
  g.fillStyle = rg; g.fillRect(m[0] - 0.6, m[1] - 0.8, 1.6, 1.2);
  // A cyan strip light along the eaves.
  g.strokeStyle = css(F.trim, 0.9); g.lineWidth = px * 1.6;
  g.beginPath(); g.moveTo(shed.T[3][0], shed.T[3][1] + 0.04); g.lineTo(shed.T[2][0], shed.T[2][1] + 0.04); g.stroke();
  // Chimney with smoke; a conveyor with ore riding up.
  const [cx, cy] = P.cylinder(x + 1.9, y + 0.5, 0.11, 0.7, [90, 70, 60], { z0: 0.6 });
  P.smoke(cx, cy - 0.05, 0.22, 0.75, 4);
  const c0 = [x + 2.2, y + 1.85], c1 = add([x + 2.25, y + 0.95], O(0.8));
  g.strokeStyle = "#3a3430"; g.lineWidth = px * 3.2; g.beginPath(); g.moveTo(c0[0], c0[1]); g.lineTo(c1[0], c1[1]); g.stroke();
  g.fillStyle = "#c8502a";
  for (let k = 0; k < 6; k++) { const u = ((t * 0.4 + k / 6) % 1); g.beginPath(); g.arc(c0[0] + (c1[0] - c0[0]) * u, c0[1] + (c1[1] - c0[1]) * u - px * 1.5, px * 1.6, 0, Math.PI * 2); g.fill(); }
}

export function gunTower(g, px, t, x, y, aim = 0, F = FACTION.compact) {
  const P = painter(g, px, t);
  P.pad(x, y, 1, 1, 17);
  const cx = x + 0.5, cy = y + 0.55, H = 1.05;
  P.shadow(cx - 0.3, cy - 0.2, 0.6, 0.4, H + 0.3);
  // Four braced legs.
  g.strokeStyle = "#141218"; g.lineWidth = px * 2.2;
  const legs = [[-0.28, -0.18], [0.28, -0.18], [0.28, 0.2], [-0.28, 0.2]];
  const topAt = (dx, dy) => add([cx + dx * 0.55, cy + dy * 0.55], O(H));
  for (const [dx, dy] of legs) { const b = [cx + dx, cy + dy], tt = topAt(dx, dy); g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(tt[0], tt[1]); g.stroke(); }
  g.lineWidth = px * 1.2; g.strokeStyle = "#2a2630";
  for (let k = 1; k < 4; k++) {
    const z = (k / 4) * H, s = 1 - (k / 4) * 0.45;
    const pts = legs.map(([dx, dy]) => add([cx + dx * s, cy + dy * s], O(z)));
    poly(g, pts); g.stroke();
  }
  // The cabin: black steel, gold trim, twin guns turning to the aim, a sweeping searchlight.
  const cab = P.box(cx - 0.24, cy - 0.17, 0.48, 0.34, 0.26, F.body, { z0: H });
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.5;
  g.beginPath(); g.moveTo(cab.T[3][0], cab.T[3][1]); g.lineTo(cab.T[2][0], cab.T[2][1]); g.lineTo(cab.T[1][0], cab.T[1][1]); g.stroke();
  const pivot = add([cx, cy + 0.05], O(H + 0.15));
  const recoil = Math.max(0, Math.sin(t * 7)) ** 8 * 0.06;
  for (const off of [-0.05, 0.05]) {
    g.strokeStyle = "#0e0e12"; g.lineWidth = px * 2.4;
    const ox = Math.cos(aim + Math.PI / 2) * off, oy = Math.sin(aim + Math.PI / 2) * off * 0.5;
    g.beginPath(); g.moveTo(pivot[0] + ox, pivot[1] + oy);
    g.lineTo(pivot[0] + ox + Math.cos(aim) * (0.42 - recoil), pivot[1] + oy + Math.sin(aim) * (0.42 - recoil) * 0.55); g.stroke();
  }
  if (Math.sin(t * 7) > 0.97) { // muzzle flash
    const mx = pivot[0] + Math.cos(aim) * 0.48, my = pivot[1] + Math.sin(aim) * 0.48 * 0.55;
    const fl = g.createRadialGradient(mx, my, 0, mx, my, 0.14);
    fl.addColorStop(0, "rgba(255,245,200,1)"); fl.addColorStop(1, "rgba(255,160,40,0)");
    g.fillStyle = fl; g.fillRect(mx - 0.15, my - 0.15, 0.3, 0.3);
  }
  const sw = Math.sin(t * 0.6) * 0.7 + 1.2;
  const cone = g.createRadialGradient(pivot[0], pivot[1], 0, pivot[0], pivot[1], 1.6);
  cone.addColorStop(0, "rgba(255,245,200,.28)"); cone.addColorStop(1, "rgba(255,245,200,0)");
  g.fillStyle = cone; g.beginPath(); g.moveTo(pivot[0], pivot[1]); g.arc(pivot[0], pivot[1], 1.6, sw - 0.18, sw + 0.18); g.closePath(); g.fill();
  // Razor wire round the base.
  g.strokeStyle = "rgba(190,190,195,.7)"; g.lineWidth = px * 0.8;
  g.beginPath();
  for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; const r = 0.44 + Math.sin(k * 3) * 0.02; const px2 = cx + Math.cos(a) * r, py2 = cy + Math.sin(a) * r * 0.6; k ? g.lineTo(px2, py2) : g.moveTo(px2, py2); }
  g.stroke();
}

// --- units: upright ¾ figures (usaciv's people, at battle scale) and vehicles built from the same lit boxes ---------

/** A lit prism: a footprint polygon (convex, world points, any rotation) from z0 up h. Draws the walls that face the
 * viewer (south and east-ish, as the oblique shows them), shaded by how they face the light, then the lit top. */
export function prism(g, px, pts, z0, h, c, { topC = null, ink = true } = {}) {
  const F = pts.map((p) => add(p, O(z0))), T = pts.map((p) => add(p, O(z0 + h)));
  const n = pts.length;
  // Winding-independent outward normals.
  let area = 0;
  for (let k = 0; k < n; k++) { const a = pts[k], b = pts[(k + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sgn = area > 0 ? 1 : -1;
  const faces = [];
  for (let k = 0; k < n; k++) {
    const a = pts[k], b = pts[(k + 1) % n];
    const nx = (b[1] - a[1]) * sgn, ny = -(b[0] - a[0]) * sgn, len = Math.hypot(nx, ny) || 1;
    const vx = nx / len, vy = ny / len;
    if (vy * 1 + vx * SKEW < 0.02) continue; // faces away from the viewer
    const light = 0.12 - 0.42 * Math.max(0, vx) + 0.1 * Math.max(0, -vx) - 0.05 * vy; // east faces darkest
    faces.push({ k, depth: (a[1] + b[1]) / 2, light });
  }
  faces.sort((p, q) => p.depth - q.depth);
  g.lineJoin = "round";
  for (const f of faces) {
    const k = f.k, k2 = (k + 1) % n;
    fill(g, [F[k], F[k2], T[k2], T[k]], css(shade(c, f.light)));
    if (ink) { g.strokeStyle = "rgba(20,12,6,.55)"; g.lineWidth = px * 0.7; g.stroke(); }
  }
  fill(g, T, css(topC || shade(c, 0.2)));
  if (ink) { g.strokeStyle = "rgba(20,12,6,.55)"; g.lineWidth = px * 0.7; g.stroke(); }
  return T;
}
/** The corners of a w×d rectangle centred at (cx, cy) in a unit's frame, rotated by dir, placed at (x, y). */
export const rect = (x, y, dir, cx, cy, w, d) => {
  const c = Math.cos(dir), s = Math.sin(dir);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [x + (cx + u) * c - (cy + v) * s, y + (cx + u) * s + (cy + v) * c]);
};

/** An infantry figure standing at (x, y) (its feet), facing dir; marching when moving. ~0.42 km tall. */
export function infantry(g, px, t, x, y, dir, { moving = false, skin = 3, kind = "crew", F = FACTION.collective, seed = 0 } = {}) {
  const fx = Math.cos(dir), fy = Math.sin(dir);
  const side = fx >= 0 ? 1 : -1;
  const back = fy < -0.45, front = fy > 0.45;
  const step = moving ? Math.sin(t * 9 + seed * 3) : 0;
  const heavy = kind === "heavy";
  const S = heavy ? 1.12 : 1;
  const ink = "rgba(16,10,6,.9)";
  g.save();
  g.translate(x, y);
  g.fillStyle = "rgba(20,10,4,.35)"; g.beginPath(); g.ellipse(0.05, 0.01, 0.09 * S, 0.035, 0, 0, Math.PI * 2); g.fill();
  g.translate(0, moving ? -Math.abs(step) * 0.012 : 0);
  g.scale(side * S, S);
  g.lineJoin = "round"; g.lineCap = "round";
  const cloth = heavy ? [96, 62, 40] : F.cloth;
  // Legs (the far one darker), boots.
  for (const [k, ox] of [[-1, -0.028], [1, 0.028]]) {
    const sw = (back || front ? 0 : step * k * 0.05);
    const lift = (back || front) ? Math.max(0, step * k) * 0.025 : 0;
    g.strokeStyle = css(shade(cloth, k < 0 ? -0.45 : -0.28)); g.lineWidth = 0.045;
    g.beginPath(); g.moveTo(ox * 0.6, -0.17); g.lineTo(ox + sw, -0.03 - lift); g.stroke();
    g.fillStyle = "#1e1814"; g.beginPath(); g.ellipse(ox + sw + 0.012, -0.018 - lift, 0.03, 0.017, 0, 0, Math.PI * 2); g.fill();
  }
  // Torso, lit from the upper left.
  const tg = g.createLinearGradient(-0.07, -0.34, 0.07, -0.16);
  tg.addColorStop(0, css(shade(cloth, 0.22))); tg.addColorStop(1, css(shade(cloth, -0.25)));
  g.fillStyle = tg; g.beginPath(); g.roundRect(-0.065 * (heavy ? 1.2 : 1), -0.34, 0.13 * (heavy ? 1.2 : 1), 0.19, 0.035); g.fill();
  g.strokeStyle = ink; g.lineWidth = px * 0.9; g.stroke();
  if (heavy) {
    g.fillStyle = "#8a8890";
    for (const ox of [-0.075, 0.075]) { g.beginPath(); g.ellipse(ox, -0.32, 0.04, 0.028, 0, 0, Math.PI * 2); g.fill(); g.stroke(); }
    g.fillStyle = "#c8a24a"; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(-0.04 + k * 0.027, -0.24, px * 1.2, 0, Math.PI * 2); g.fill(); } // studs
  } else if (!back) {
    g.fillStyle = "#3a3634"; g.fillRect(-0.05, -0.33, 0.1, 0.12); // a dark work vest
    g.fillStyle = css(F.trim); g.fillRect(-0.05, -0.27, 0.1, 0.018);
  } else {
    g.fillStyle = "#e8a83a"; g.fillRect(-0.055, -0.33, 0.11, 0.15);
    g.fillStyle = css(F.trim); g.fillRect(-0.055, -0.3, 0.11, 0.016); g.fillRect(-0.055, -0.24, 0.11, 0.016);
  }
  // The weapon and the arms holding it.
  const swing = moving && !back && !front ? step * 0.02 : 0;
  if (heavy) {
    g.fillStyle = "#2a2622"; g.beginPath(); g.roundRect(-0.09, -0.4 + swing * 0.3, 0.26, 0.05, 0.015); g.fill(); g.stroke(); // tube on the shoulder
    g.fillStyle = "#5a5248"; g.fillRect(0.15, -0.405 + swing * 0.3, 0.03, 0.06);
  } else if (back) {
    g.strokeStyle = "#1a1816"; g.lineWidth = 0.022; g.beginPath(); g.moveTo(-0.06, -0.36); g.lineTo(0.06, -0.18); g.stroke();
  } else {
    g.strokeStyle = "#1a1816"; g.lineWidth = 0.022;
    const ry = front ? -0.22 : -0.25 + swing;
    g.beginPath(); g.moveTo(front ? -0.07 : -0.02, front ? -0.2 : ry); g.lineTo(front ? 0.08 : 0.17, front ? -0.27 : ry - 0.01); g.stroke();
  }
  g.fillStyle = css(SKIN[skin]);
  if (!back) for (const ax of [0.02, 0.07]) { g.beginPath(); g.arc(heavy ? ax - 0.03 : ax, heavy ? -0.37 : -0.245 + swing, 0.022, 0, Math.PI * 2); g.fill(); }
  // Head: face (unless we see their back), then the helmet, lit from the upper left.
  g.fillStyle = css(SKIN[skin]); g.beginPath(); g.arc(0.005, -0.385, 0.045, 0, Math.PI * 2); g.fill();
  g.strokeStyle = ink; g.lineWidth = px * 0.9; g.stroke();
  if (!back) { g.fillStyle = "#1a120c"; g.beginPath(); g.arc(front ? -0.014 : 0.022, -0.385, px * 1.1, 0, Math.PI * 2); g.fill(); if (front) { g.beginPath(); g.arc(0.022, -0.385, px * 1.1, 0, Math.PI * 2); g.fill(); } }
  const helm = heavy ? [64, 56, 52] : [232, 176, 58];
  const hg = g.createRadialGradient(-0.02, -0.43, 0, 0, -0.41, 0.06);
  hg.addColorStop(0, css(shade(helm, 0.4))); hg.addColorStop(1, css(shade(helm, -0.3)));
  g.fillStyle = hg; g.beginPath(); g.ellipse(0, -0.405, 0.055, 0.04, 0, Math.PI, 0); g.lineTo(0.06, -0.4); g.lineTo(-0.06, -0.4); g.closePath(); g.fill(); g.stroke();
  if (heavy) { g.fillStyle = css(F.trim); g.fillRect(-0.02, -0.405, 0.06, 0.014); } // visor
  g.restore();
}

/** The war rig: a six-wheeled art car built from lit boxes, heading dir, its roof gun turning to aim. */
export function warRig(g, px, t, x, y, dir, { moving = false, aim = null, F = FACTION.collective, seed = 0 } = {}) {
  const P = painter(g, px, t);
  const c = Math.cos(dir), s = Math.sin(dir);
  const at = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  if (moving) {
    for (let k = 0; k < 5; k++) {
      const ph = (t * 1.6 + k / 5 + seed) % 1;
      const [bx, by] = at(-0.7 - ph * 0.7, Math.sin(k * 7) * 0.12);
      g.fillStyle = `rgba(190,130,80,${0.35 * (1 - ph)})`; g.beginPath(); g.arc(bx, by, 0.06 + ph * 0.18, 0, Math.PI * 2); g.fill();
    }
  }
  // Shadow, then the far wheels, the body, the near wheels.
  const shadowPts = rect(x, y, dir, 0, 0, 1.3, 0.72);
  fill(g, hull(shadowPts.concat(shadowPts.map((p) => [p[0] + 0.32, p[1] + 0.18]))), "rgba(20,10,4,.33)");
  const wheel = (u, v) => {
    const [wx, wy] = at(u, v);
    const roll = moving ? t * 10 : 0;
    g.fillStyle = "#16120e"; g.beginPath(); g.ellipse(wx - SKEW * 0.08, wy - 0.06, 0.11, 0.09, dir, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#4a4440"; g.lineWidth = px * 1;
    for (let k = 0; k < 3; k++) { const a = roll + (k * Math.PI) / 3; g.beginPath(); g.moveTo(wx - SKEW * 0.08 + Math.cos(a) * 0.05, wy - 0.06 + Math.sin(a) * 0.04); g.lineTo(wx - SKEW * 0.08 - Math.cos(a) * 0.05, wy - 0.06 - Math.sin(a) * 0.04); g.stroke(); }
    g.fillStyle = "#8a8480"; g.beginPath(); g.arc(wx - SKEW * 0.08, wy - 0.06, 0.025, 0, Math.PI * 2); g.fill();
  };
  const wheels = [[-0.42, -0.36], [0, -0.36], [0.42, -0.36], [-0.42, 0.36], [0, 0.36], [0.42, 0.36]];
  const far = wheels.filter(([u, v]) => at(u, v)[1] < y), near = wheels.filter(([u, v]) => at(u, v)[1] >= y);
  far.forEach(([u, v]) => wheel(u, v));
  prism(g, px, rect(x, y, dir, 0, 0, 1.3, 0.62), 0.08, 0.1, F.dark); // chassis
  const bed = prism(g, px, rect(x, y, dir, -0.18, 0, 0.82, 0.56), 0.18, 0.16, F.body); // armoured bed
  prism(g, px, rect(x, y, dir, 0.42, 0, 0.4, 0.54), 0.18, 0.3, shade(F.body, 0.06)); // cab
  // Windscreen on the cab's front face, a cyan stripe along the bed.
  const ws = rect(x, y, dir, 0.62, 0, 0.02, 0.4).map((p) => add(p, O(0.34)));
  fill(g, [ws[0], ws[1], add(ws[1], [0, 0.1]), add(ws[0], [0, 0.1])], "rgba(30,44,60,.95)");
  g.strokeStyle = css(F.trim); g.lineWidth = px * 1.8;
  g.beginPath(); g.moveTo(bed[3][0], bed[3][1]); g.lineTo(bed[2][0], bed[2][1]); g.stroke();
  P.rivets(bed[0][0], bed[0][1], bed[1][0], bed[1][1], 6);
  // Bull bar.
  const bb = rect(x, y, dir, 0.67, 0, 0.04, 0.6).map((p) => add(p, O(0.18)));
  g.strokeStyle = "#9a9894"; g.lineWidth = px * 1.6; g.beginPath(); g.moveTo(bb[1][0], bb[1][1]); g.lineTo(bb[2][0], bb[2][1]); g.stroke();
  // Roof gun on its ring, turning to aim.
  const a = aim ?? dir;
  const ring = add(at(-0.2, 0), O(0.36));
  P.cylinder(at(-0.2, 0)[0], at(-0.2, 0)[1], 0.12, 0.08, [70, 66, 62], { z0: 0.34 });
  g.strokeStyle = "#141210"; g.lineWidth = px * 3;
  g.beginPath(); g.moveTo(ring[0], ring[1] - 0.06); g.lineTo(ring[0] + Math.cos(a) * 0.42, ring[1] - 0.06 + Math.sin(a) * 0.42 * 0.6); g.stroke();
  near.forEach(([u, v]) => wheel(u, v));
  if (moving) { const ex = add(at(0.25, 0.3), O(0.5)); P.smoke(ex[0], ex[1], 0.09, 0.8, seed + 3); }
}
