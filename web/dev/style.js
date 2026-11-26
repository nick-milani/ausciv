// The style sample (dev/style.html): one scene drawn in code at three zooms, animated, plus build cards drawn by the
// same functions. Nothing here is a bitmap: every frame is painted from vector shapes.
import { siteOffice, solarFarm, oreProcessor, gunTower, infantry, warRig, FACTION } from "../js/ext/battle/vector.js";

// The scene, in km: a corner of a Collective base on red Pilbara dirt, a squad marching out, a war rig, and a Compact
// gun tower on the rise to the east.
const W = 12, H = 6.5;
function hash(i, s = 0) { let h = Math.imul(i + 1, 2654435761) ^ Math.imul(s + 3, 40503); h = Math.imul(h ^ (h >>> 15), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }

function ground(g, px, x0, y0, x1, y1) {
  // Red earth with a warm gradient, gibber stones, spinifex tufts and dry creek lines: usaciv's glyphs, at battle scale.
  const gr = g.createLinearGradient(0, y0, 0, y1);
  gr.addColorStop(0, "#b2552c"); gr.addColorStop(1, "#9a4524");
  g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  for (let k = 0; k < 380; k++) { // mottling
    const x = hash(k, 1) * W, y = hash(k, 2) * H, r = 0.15 + hash(k, 3) * 0.5;
    g.fillStyle = hash(k, 4) < 0.5 ? "rgba(214,120,70,.12)" : "rgba(90,36,16,.12)";
    g.beginPath(); g.ellipse(x, y, r, r * 0.6, hash(k, 5) * 3, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(70,30,14,.45)"; g.lineWidth = px * 2.2; // a dry creek
  g.beginPath(); g.moveTo(0, 5.6);
  for (let x = 0; x <= W; x += 0.4) g.lineTo(x, 5.6 - Math.sin(x * 0.7) * 0.35 - x * 0.06);
  g.stroke();
  g.strokeStyle = "rgba(240,190,140,.18)"; g.lineWidth = px * 0.8; g.stroke();
  for (let k = 0; k < 260; k++) { // gibber stones
    const x = hash(k, 11) * W, y = hash(k, 12) * H, r = 0.02 + hash(k, 13) * 0.04;
    g.fillStyle = "#5a3020"; g.beginPath(); g.ellipse(x, y, r, r * 0.7, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,200,160,.35)"; g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.25, 0, 0, Math.PI * 2); g.fill();
  }
  for (let k = 0; k < 90; k++) { // spinifex: a hummock of spiky blades, lit on the upper left
    const x = hash(k, 21) * W, y = hash(k, 22) * H, s = 0.1 + hash(k, 23) * 0.12;
    if (x > 0.5 && x < 7.5 && y > 0.4 && y < 4.2) continue; // the base pads
    g.fillStyle = "rgba(30,14,6,.3)"; g.beginPath(); g.ellipse(x + s * 0.3, y + s * 0.25, s * 1.1, s * 0.5, 0, 0, Math.PI * 2); g.fill();
    for (let j = 0; j < 9; j++) {
      const a = Math.PI + (j / 8) * Math.PI;
      g.strokeStyle = j < 4 ? "#c8b45a" : "#8a7a34"; g.lineWidth = px * 1.1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s * 0.9); g.stroke();
    }
  }
}

function scene(g, px, t) {
  ground(g, px, 0, 0, W, H);
  solarFarm(g, px, t, 0.6, 0.5);
  siteOffice(g, px, t, 3.0, 0.6);
  oreProcessor(g, px, t, 2.9, 2.9);
  // The squad marches east along the track; the rig rolls beside it, turret on the tower.
  const march = (t * 0.35) % 3;
  const tower = [10.0, 2.2];
  for (let k = 0; k < 6; k++) {
    const x = 6.3 + march + (k % 3) * 0.42, y = 3.95 + Math.floor(k / 3) * 0.45;
    infantry(g, px, t, x, y, 0, { moving: true, skin: [1, 4, 7, 2, 6, 3][k], kind: k === 2 || k === 5 ? "heavy" : "crew", seed: k * 1.7 });
  }
  // Guards on the base, facing every way (back view, front view, left, right).
  [[2.4, 2.75, -Math.PI / 2, 0], [5.8, 2.6, Math.PI / 2, 5], [6.0, 1.3, Math.PI, 2], [1.9, 4.6, 0.3, 6]].forEach(([x, y, d, sk], k) =>
    infantry(g, px, t, x, y, d, { skin: sk, kind: k === 3 ? "heavy" : "crew", seed: k }));
  const rx = 6.9 + march, ry = 3.2;
  warRig(g, px, t, rx, ry, 0, { moving: true, aim: Math.atan2(tower[1] - ry, tower[0] + 0.5 - rx), seed: 0.4 });
  gunTower(g, px, t, tower[0], tower[1], Math.atan2(ry - tower[1], rx - tower[0]) , FACTION.compact);
  infantry(g, px, t, 9.3, 3.4, Math.PI, { skin: 5, F: FACTION.compact, kind: "crew" });
}

function view(id, scale, cx, cy, wcss, hcss) {
  const cv = document.getElementById(id);
  const dpr = window.devicePixelRatio || 1;
  const fit = () => {
    const w = cv.parentElement.clientWidth;
    cv.width = Math.round(w * dpr); cv.height = Math.round(w * (hcss / wcss) * dpr);
  };
  fit();
  addEventListener("resize", fit);
  return (t) => {
    const g = cv.getContext("2d");
    const cssW = cv.width / dpr, cssH = cv.height / dpr;
    const s = scale * (cssW / wcss); // keep the stated px/km at the design width
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cssW / 2 - cx * s), dpr * (cssH / 2 - cy * s));
    g.fillStyle = "#000"; g.fillRect(cx - cssW / s, cy - cssH / s, (cssW / s) * 2, (cssH / s) * 2);
    scene(g, 1 / s, t);
  };
}

const views = [
  view("v1", 72, W / 2 + 0.2, H / 2 - 0.2, 900, 330),
  view("v2", 150, 4.4, 1.9, 440, 260),
  view("v3", 360, 7.9, 3.85, 440, 260),
];

// Build cards: the same drawing functions, framed small.
const CARDS = [
  ["Solar farm", "$300", (g, px, t) => solarFarm(g, px, t, 0, 0), 2, 2, 0, 0],
  ["Ore processor", "$1,600", (g, px, t) => oreProcessor(g, px, t, 0, 0), 3, 2, 1, 0.62],
  ["Site office", "built", (g, px, t) => siteOffice(g, px, t, 0, 0), 3, 2, 0, 0],
  ["War rig", "$900", (g, px, t) => warRig(g, px, t, 0.9, 0.55, -0.5, { aim: -0.5 }), 1.8, 1.1, 3, 0],
];
const cardDraws = CARDS.map(([name, cost, draw, w, h, queued, prog]) => {
  const el = document.createElement("div");
  el.className = "b";
  el.innerHTML = `<canvas></canvas>${queued ? `<span class="q">${queued}</span>` : ""}<div class="n">${name}</div><div class="c">${cost}</div>${prog ? '<div class="prog"><i></i></div>' : ""}`;
  document.getElementById("builds").append(el);
  const cv = el.querySelector("canvas");
  return (t) => {
    const dpr = window.devicePixelRatio || 1;
    const cw = cv.clientWidth, ch = cv.clientHeight;
    if (cv.width !== Math.round(cw * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
    const g = cv.getContext("2d");
    const s = Math.min(cw / (w + 0.9), ch / (h + 1.4));
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cw / 2 - (w / 2) * s), dpr * (ch / 2 - (h / 2 - 0.35) * s));
    g.clearRect(-5, -5, 20, 20);
    draw(g, 1 / s, t);
  };
});

function frame(now) {
  const t = now / 1000;
  for (const v of views) v(t);
  for (const c of cardDraws) c(t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
