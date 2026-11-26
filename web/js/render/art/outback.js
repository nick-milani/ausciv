// Australian landscape stamps for the terrain art (render/art/terrain.js plans where they go). All art is drawn in
// code, in R units (1 = the hex radius) around the stamp's anchor: the base point for upright art, the hex centre
// for ground art. px = one device pixel in R units.
//
//   gum        a eucalypt: pale twisting trunk, clumpy olive crown with sky showing through
//   spinifex   a hummock of spiky grass, a dome of straw-green needles (arid interior, Pilbara)
//   termite    a red cathedral termite mound (the tropical north)
//   dunefield  long parallel red sand ridges running NNW–SSE, with spinifex in the swales (ground art)
//   gibber     stony desert pavement: closely packed red-brown and dark varnished pebbles (ground art)
//   saltpan    a white salt crust with polygon cracks, a pink brine edge and a damp margin (ground art)
//   nullarbor  pale limestone plain dotted with low blue-grey saltbush (ground art)
import { rng } from "./sprites.js";

const TAU = Math.PI * 2;

function softShadow(g, x, y, rx, ry, a) {
  g.save();
  g.translate(x, y);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gr.addColorStop(0, `rgba(30,14,4,${a})`);
  gr.addColorStop(0.55, `rgba(30,14,4,${a * 0.55})`);
  gr.addColorStop(1, "rgba(30,14,4,0)");
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, rx, 0, TAU);
  g.fill();
  g.restore();
}

function hexClip(g, f) {
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    k ? g.lineTo(Math.cos(a) * f, Math.sin(a) * f) : g.moveTo(Math.cos(a) * f, Math.sin(a) * f);
  }
  g.closePath();
  g.clip();
}

/** Feathered hex mask: ground art fades out toward the hex edge so neighbouring cells blend. */
function featherOut(g, inner = 0.55) {
  g.globalCompositeOperation = "destination-in";
  const gr = g.createRadialGradient(0, 0, inner, 0, 0, 1.02);
  gr.addColorStop(0, "rgba(0,0,0,1)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr;
  g.fillRect(-1.1, -1.2, 2.2, 2.4);
  g.globalCompositeOperation = "source-over";
}

// --- eucalypt ------------------------------------------------------------------------------------------------------

const GUM_CROWNS = [
  { dark: "#3c4a2a", mid: "#62733f", light: "#93a462", hi: "#c3cd8f" }, // olive
  { dark: "#334535", mid: "#566d50", light: "#86a07a", hi: "#b8cbaa" }, // blue-grey
  { dark: "#45472a", mid: "#707142", light: "#a3a061", hi: "#d1ca92" }, // dry yellow-olive
];

/** A eucalypt with its base at (x, y) and height h. kind "ghost" = the white-trunked gum of the north. */
export function gumTree(g, x, y, h, v, px, { shadow = true, ghost = false } = {}) {
  const r = rng(v * 811 + 17);
  const pal = GUM_CROWNS[v % GUM_CROWNS.length];
  if (shadow) softShadow(g, x + h * 0.22, y, h * 0.34, h * 0.09, 0.3);
  // Trunk: forks into two or three limbs, pale with a darker shadow side.
  const lean = (r() - 0.5) * h * 0.12;
  const fork = y - h * (0.45 + r() * 0.1);
  const limbs = [[-0.22, 0.86], [0.2, 0.9], [0.02, 1.0]].slice(0, 2 + (r() < 0.5));
  const trunk = ghost ? ["#f3efe4", "#bdb6a6"] : ["#d9ccb3", "#8f7b62"];
  const stroke = (pts, wd, col) => {
    g.beginPath();
    pts.forEach(([a, b], k) => (k ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.lineWidth = wd;
    g.strokeStyle = col;
    g.lineCap = "round";
    g.stroke();
  };
  const tw = Math.max(h * 0.045, px * 1.4);
  stroke([[x, y], [x + lean * 0.5, y - h * 0.25], [x + lean, fork]], tw + px * 1.4, "rgba(40,28,16,.7)");
  stroke([[x, y], [x + lean * 0.5, y - h * 0.25], [x + lean, fork]], tw, trunk[0]);
  stroke([[x + tw * 0.25, y], [x + lean * 0.5 + tw * 0.25, y - h * 0.25], [x + lean + tw * 0.2, fork]], tw * 0.35, trunk[1]);
  const tips = [];
  for (const [dx, top] of limbs) {
    const tx = x + lean + dx * h * (0.7 + r() * 0.4), ty = y - h * top * (0.85 + r() * 0.15);
    const mx = (x + lean + tx) / 2 + (r() - 0.5) * h * 0.08, my = (fork + ty) / 2;
    stroke([[x + lean, fork], [mx, my], [tx, ty]], tw * 0.62 + px, "rgba(40,28,16,.6)");
    stroke([[x + lean, fork], [mx, my], [tx, ty]], tw * 0.62, trunk[0]);
    tips.push([tx, ty]);
  }
  // Crown: separate clumps at the limb tips (eucalypts show sky between their leaf clusters).
  for (const [tx, ty] of tips) {
    const n = 3 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const cx = tx + (r() - 0.5) * h * 0.26, cy = ty + (r() - 0.6) * h * 0.14, cr = h * (0.09 + r() * 0.06);
      g.beginPath();
      g.ellipse(cx, cy, cr * 1.25 + px, cr * 0.8 + px, 0, 0, TAU);
      g.fillStyle = "rgba(22,28,12,.55)";
      g.fill();
      const gr = g.createRadialGradient(cx - cr * 0.5, cy - cr * 0.5, cr * 0.1, cx, cy, cr * 1.25);
      gr.addColorStop(0, pal.hi);
      gr.addColorStop(0.4, pal.light);
      gr.addColorStop(0.8, pal.mid);
      gr.addColorStop(1, pal.dark);
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(cx, cy, cr * 1.25, cr * 0.8, 0, 0, TAU);
      g.fill();
    }
  }
}

export function paintGum(g, upx, v, kind) {
  gumTree(g, 0, 0, 0.5, v, 1 / upx, { ghost: kind === "ghost" });
}

/** A stand of gums (forest clump): 4–6 trees of mixed size, back to front. kind "rain" = dense rainforest. */
export function paintGumClump(g, upx, v, kind) {
  const r = rng(v * 7349 + 5);
  const px = 1 / upx;
  const rain = kind === "rain";
  const n = rain ? 7 : 4 + Math.floor(r() * 3);
  const trees = [];
  for (let k = 0; k < n; k++) {
    const ang = (k / n) * TAU + r() * 0.6, rad = k === 0 ? 0 : 0.55 + r() * 0.45;
    trees.push({ x: Math.cos(ang) * 0.32 * rad, y: Math.sin(ang) * 0.1 * rad, h: (rain ? 0.4 : 0.46) + r() * 0.14, v: Math.floor(r() * 97) });
  }
  trees.sort((p, q) => p.y - q.y);
  softShadow(g, 0.14, 0.03, 0.48, 0.14, 0.3);
  for (const t of trees) {
    if (rain) rainTree(g, t.x, t.y, t.h, t.v, px);
    else gumTree(g, t.x, t.y, t.h, t.v, px, { shadow: false });
  }
}

const RAIN_PAL = [
  ["#0f2a16", "#1d4a24", "#2f6e33", "#5f9a4a", "#a5cf7a"],
  ["#10281c", "#1a4430", "#2a6745", "#4f9160", "#8fc28a"],
  ["#1a2c10", "#2d4a19", "#4a7228", "#78a442", "#b9d77a"],
];

/** A rainforest tree: a tall buttressed trunk under a broad, layered, very dark-green crown. */
function rainTree(g, x, y, h, v, px) {
  const r = rng(v * 557 + 3);
  const P = RAIN_PAL[v % RAIN_PAL.length];
  g.fillStyle = "#4a3a28";
  g.fillRect(x - h * 0.03, y - h * 0.5, h * 0.06, h * 0.5);
  const cx = x, cy = y - h * 0.66, R = h * 0.34;
  const lobes = [];
  for (let k = 0; k < 7; k++) lobes.push([(r() - 0.5) * 1.3, (r() - 0.55) * 0.7, 0.45 + r() * 0.3]);
  lobes.sort((p, q) => p[1] - q[1]);
  for (const [dx, dy, f] of lobes) {
    const lx = cx + dx * R, ly = cy + dy * R, lr = f * R;
    g.beginPath();
    g.arc(lx, ly, lr + px, 0, TAU);
    g.fillStyle = "rgba(5,16,6,.7)";
    g.fill();
    const gr = g.createRadialGradient(lx - lr * 0.4, ly - lr * 0.45, lr * 0.05, lx, ly, lr);
    gr.addColorStop(0, P[4]);
    gr.addColorStop(0.35, P[3]);
    gr.addColorStop(0.75, P[2]);
    gr.addColorStop(1, P[1]);
    g.fillStyle = gr;
    g.beginPath();
    g.arc(lx, ly, lr, 0, TAU);
    g.fill();
  }
}

// --- spinifex and termite mounds -------------------------------------------------------------------------------------

export function paintSpinifex(g, upx, v) {
  const r = rng(v * 983 + 11);
  const px = 1 / upx;
  const W = 0.15 + r() * 0.06, H = 0.08 + r() * 0.03;
  softShadow(g, 0.04, 0.01, W * 1.2, W * 0.3, 0.3);
  // Dome body.
  g.beginPath();
  g.ellipse(0, -H * 0.3, W, H, 0, Math.PI, TAU);
  g.lineTo(W, 0);
  g.closePath();
  const gr = g.createLinearGradient(-W, -H, W * 0.6, 0);
  gr.addColorStop(0, "#d6c77e");
  gr.addColorStop(0.5, "#a99a52");
  gr.addColorStop(1, "#6e6530");
  g.fillStyle = gr;
  g.fill();
  // Needles fanning out from the base.
  const n = upx > 60 ? 26 : 14;
  for (let k = 0; k < n; k++) {
    const a = Math.PI * (1.05 + (k / (n - 1)) * 0.9) + (r() - 0.5) * 0.08;
    const len = (0.75 + r() * 0.45) * (Math.abs(Math.cos(a)) * W + Math.abs(Math.sin(a)) * H * 1.6);
    const bx = (r() - 0.5) * W * 0.5;
    g.beginPath();
    g.moveTo(bx, 0);
    g.lineTo(bx + Math.cos(a) * len, -H * 0.15 + Math.sin(a) * len);
    g.strokeStyle = k % 3 === 0 ? "rgba(240,228,160,.9)" : k % 3 === 1 ? "rgba(150,140,70,.9)" : "rgba(98,90,40,.85)";
    g.lineWidth = Math.max(px, 0.008);
    g.stroke();
  }
}

export function paintTermite(g, upx, v) {
  const r = rng(v * 431 + 29);
  const px = 1 / upx;
  const H = 0.2 + r() * 0.1, W = 0.07 + r() * 0.02;
  softShadow(g, H * 0.35, 0.005, H * 0.5, 0.035, 0.34);
  // A lumpy spire: a broad flared base narrowing fast to a thin rounded tip, with knobbly fluted sides.
  const left = [], right = [];
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, wd = W * (1 - t) ** 1.6 * (0.8 + r() * 0.4) + W * 0.12;
    left.push([-wd, -t * H]);
    right.push([wd * (0.85 + r() * 0.3), -t * H]);
  }
  g.beginPath();
  g.moveTo(-W * 1.15, 0.004);
  left.forEach(([x, y]) => g.lineTo(x, y));
  g.quadraticCurveTo(0, -H * 1.08, right[steps][0], right[steps][1]);
  for (let k = steps; k >= 0; k--) g.lineTo(...right[k]);
  g.lineTo(W * 1.15, 0.004);
  g.closePath();
  g.strokeStyle = "rgba(50,20,8,.8)";
  g.lineWidth = px * 1.6;
  g.stroke();
  const gr = g.createLinearGradient(-W, 0, W, 0);
  gr.addColorStop(0, "#e09a5c");
  gr.addColorStop(0.45, "#b8663a");
  gr.addColorStop(1, "#7a3c20");
  g.fillStyle = gr;
  g.fill();
  if (upx > 50) {
    g.strokeStyle = "rgba(255,214,170,.35)";
    g.lineWidth = px;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.moveTo(-W * 0.6, -H * (k / 4.5));
      g.lineTo(-W * 0.3, -H * (k / 4.5) - 0.02);
      g.stroke();
    }
  }
}

// --- ground art ------------------------------------------------------------------------------------------------------

/** Linear dunes: long parallel ridges trending NNW–SSE across the hex, sunlit crest on the west, shade on the east. */
export function paintDunefield(g, upx, v) {
  const r = rng(v * 677 + 41);
  const px = 1 / upx;
  g.save();
  hexClip(g, 0.98);
  g.rotate(0.32); // NNW–SSE (foreshortened)
  const gap = 0.26 + r() * 0.06;
  const off = r() * gap;
  for (let x = -1.3 + off; x < 1.3; x += gap) {
    const wob = (r() - 0.5) * 0.05, wd = gap * (0.3 + r() * 0.12);
    const path = (dx) => {
      g.beginPath();
      g.moveTo(x + dx, -1.3);
      for (let y = -1.3; y <= 1.3; y += 0.13) g.lineTo(x + dx + Math.sin(y * 3 + v + x * 7) * 0.025 + wob, y);
    };
    // Shaded lee slope (east), then the lit windward slope (west), then the crest line.
    path(wd * 0.35);
    g.lineWidth = wd;
    g.strokeStyle = "rgba(110,40,14,.28)";
    g.stroke();
    path(-wd * 0.2);
    g.lineWidth = wd * 0.8;
    g.strokeStyle = "rgba(255,180,120,.18)";
    g.stroke();
    path(0);
    g.lineWidth = Math.max(px * 1.2, 0.01);
    g.strokeStyle = "rgba(255,226,180,.55)";
    g.stroke();
  }
  g.restore();
  featherOut(g, 0.6);
}

export function paintGibber(g, upx, v) {
  const r = rng(v * 359 + 23);
  const px = 1 / upx;
  g.save();
  hexClip(g, 0.96);
  const n = upx > 60 ? 260 : upx > 25 ? 140 : 70;
  const cols = ["#5b2c18", "#7a3e22", "#3c2216", "#9a5634", "#2e1c14"];
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * 1.9, y = (r() - 0.5) * 2.1, s = Math.max(px * 1.2, 0.012 + r() * 0.016);
    g.beginPath();
    g.ellipse(x, y, s * 1.3, s * 0.8, r() * Math.PI, 0, TAU);
    g.fillStyle = cols[k % cols.length];
    g.fill();
    if (upx > 40 && k % 3 === 0) {
      g.beginPath();
      g.arc(x - s * 0.4, y - s * 0.35, s * 0.35, 0, TAU);
      g.fillStyle = "rgba(255,220,190,.45)";
      g.fill();
    }
  }
  g.restore();
  featherOut(g, 0.5);
}

export function paintSaltpan(g, upx, v) {
  const r = rng(v * 239 + 57);
  const px = 1 / upx;
  g.save();
  hexClip(g, 1.0);
  // Damp margin, pink brine, then the white crust.
  const blob = (rx, ry, wob) => {
    g.beginPath();
    for (let k = 0; k <= 12; k++) {
      const a = (k / 12) * TAU, f = 1 - wob / 2 + r() * wob;
      const X = Math.cos(a) * rx * f, Y = Math.sin(a) * ry * f;
      k ? g.lineTo(X, Y) : g.moveTo(X, Y);
    }
    g.closePath();
  };
  blob(1.0, 1.05, 0.2);
  g.fillStyle = "rgba(150,110,90,.35)";
  g.fill();
  blob(0.88, 0.92, 0.22);
  g.fillStyle = "rgba(226,170,170,.55)";
  g.fill();
  blob(0.78, 0.82, 0.2);
  const gr = g.createRadialGradient(-0.2, -0.25, 0.05, 0, 0, 0.9);
  gr.addColorStop(0, "#fbf8f2");
  gr.addColorStop(0.7, "#ece4d8");
  gr.addColorStop(1, "#d8c9b8");
  g.fillStyle = gr;
  g.fill();
  // Polygonal crust cracks.
  if (upx > 18) {
    g.clip();
    g.strokeStyle = "rgba(150,130,115,.35)";
    g.lineWidth = Math.max(px, 0.006);
    const cell = 0.16;
    for (let y = -1; y < 1; y += cell * 0.86) {
      for (let x = -1 + ((Math.round(y / cell) & 1) * cell) / 2; x < 1; x += cell) {
        g.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * TAU + 0.5, f = cell * (0.48 + r() * 0.08);
          const X = x + Math.cos(a) * f, Y = y + Math.sin(a) * f * 0.8;
          k ? g.lineTo(X, Y) : g.moveTo(X, Y);
        }
        g.closePath();
        g.stroke();
      }
    }
  }
  g.restore();
}

export function paintNullarbor(g, upx, v) {
  const r = rng(v * 853 + 31);
  const px = 1 / upx;
  g.save();
  hexClip(g, 0.96);
  // Pale limestone blotches, then saltbush dots.
  for (let k = 0; k < 10; k++) {
    const x = (r() - 0.5) * 1.6, y = (r() - 0.5) * 1.8, s = 0.12 + r() * 0.16;
    g.beginPath();
    g.ellipse(x, y, s * 1.4, s * 0.7, 0, 0, TAU);
    g.fillStyle = k % 2 ? "rgba(240,236,214,.22)" : "rgba(120,110,80,.12)";
    g.fill();
  }
  const n = upx > 60 ? 120 : upx > 25 ? 60 : 30;
  for (let k = 0; k < n; k++) {
    const x = (r() - 0.5) * 1.8, y = (r() - 0.5) * 2, s = Math.max(px * 1.3, 0.016 + r() * 0.012);
    g.beginPath();
    g.ellipse(x + s * 0.5, y + s * 0.4, s * 1.1, s * 0.45, 0, 0, TAU);
    g.fillStyle = "rgba(60,50,30,.25)";
    g.fill();
    g.beginPath();
    g.arc(x, y, s, 0, TAU);
    g.fillStyle = k % 2 ? "#8e9a86" : "#a7ad92";
    g.fill();
  }
  g.restore();
  featherOut(g, 0.55);
}
