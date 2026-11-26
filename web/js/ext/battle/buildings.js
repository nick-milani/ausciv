// Buildings and ore, drawn in code in the period look: a ¾ "pre-rendered" view (top faces lighter, front faces
// darker, hard outlines), bold faction accents, every building on its own worn dirt pad. Building sprites are painted
// once per type, faction and zoom bucket into offscreen canvases (snapped to the 90s palette when it is on) and
// blitted every frame. Units of measure: 1 = 1 km; (0, 0) = the footprint's top-left corner.
import { FACTIONS } from "./units.js";
import { buildingSprite } from "./sprites.js";
import { drawBuildingV, hasBuildingArt } from "./vbuildings.js";
import { factionOf } from "./vector.js";

const BUCKETS = [12, 24, 48, 96]; // sprite px per km
const OVER = 1.3; // km of art above the footprint (roofs, masts, smoke)
const PADM = 0.2; // km of pad around the footprint
const cache = new Map();

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** A ¾-view box: footprint (x, y, w, d) on the ground, height h. Top face lit, front face shaded. */
function box(g, x, y, w, d, h, col, px, { top = 0.22, front = -0.3 } = {}) {
  g.lineWidth = px;
  g.strokeStyle = "rgba(10,6,4,.9)";
  g.fillStyle = shade(col, front);
  g.fillRect(x, y + d - h, w, h);
  g.strokeRect(x, y + d - h, w, h);
  g.fillStyle = shade(col, top);
  g.fillRect(x, y - h, w, d);
  g.strokeRect(x, y - h, w, d);
}

function cylinder(g, x, y, r, h, col, px) {
  g.lineWidth = px;
  g.strokeStyle = "rgba(10,6,4,.9)";
  const grd = g.createLinearGradient(x - r, 0, x + r, 0);
  grd.addColorStop(0, shade(col, 0.25));
  grd.addColorStop(0.55, col);
  grd.addColorStop(1, shade(col, -0.45));
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(x - r, y - h);
  g.lineTo(x - r, y);
  g.ellipse(x, y, r, r * 0.4, 0, Math.PI, 0, true);
  g.lineTo(x + r, y - h);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = shade(col, 0.35);
  g.beginPath();
  g.ellipse(x, y - h, r, r * 0.4, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
}

function dome(g, x, y, r, col, px, { facets = true, glass = false } = {}) {
  g.lineWidth = px;
  g.strokeStyle = "rgba(10,6,4,.9)";
  const grd = g.createRadialGradient(x - r * 0.35, y - r * 0.6, r * 0.1, x, y - r * 0.3, r * 1.1);
  grd.addColorStop(0, glass ? "rgba(220,255,255,.95)" : shade(col, 0.5));
  grd.addColorStop(0.5, glass ? "rgba(60,200,230,.85)" : col);
  grd.addColorStop(1, glass ? "rgba(10,70,100,.95)" : shade(col, -0.45));
  g.fillStyle = grd;
  g.beginPath();
  g.ellipse(x, y, r, r * 0.42, 0, 0, Math.PI);
  g.ellipse(x, y, r, r * 0.95, 0, Math.PI, 0);
  g.fill();
  g.stroke();
  if (facets) {
    g.strokeStyle = glass ? "rgba(200,255,255,.55)" : "rgba(20,10,6,.45)";
    g.lineWidth = px * 0.8;
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.ellipse(x, y, r * (k / 4), r * 0.95, 0, Math.PI, 0);
      g.stroke();
      g.beginPath();
      g.ellipse(x, y - r * 0.95 * (k / 4), r * Math.sqrt(1 - (k / 4) ** 2), r * 0.18, 0, Math.PI, 0, true);
      g.stroke();
    }
  }
}

function pad(g, w, h, px, seed) {
  // Worn dirt pad, a little bigger than the footprint, with tyre tracks and a darker rim.
  g.fillStyle = "rgba(120,78,46,.9)";
  g.beginPath();
  g.roundRect(-PADM, -PADM * 0.6, w + 2 * PADM, h + PADM * 1.6, 0.18);
  g.fill();
  g.fillStyle = "rgba(160,112,70,.9)";
  g.beginPath();
  g.roundRect(-PADM * 0.4, 0, w + PADM * 0.8, h + PADM * 0.5, 0.12);
  g.fill();
  g.strokeStyle = "rgba(70,40,22,.45)";
  g.lineWidth = px * 1.2;
  for (let k = 0; k < 3; k++) {
    const yy = h * (0.25 + 0.3 * k) + ((seed * (k + 3)) % 7) * 0.01;
    g.beginPath();
    g.moveTo(-PADM * 0.3, yy);
    g.quadraticCurveTo(w / 2, yy + 0.12, w + PADM * 0.3, yy - 0.05);
    g.stroke();
  }
}

const ART = {
  site_office(g, F, px) {
    box(g, 1.85, 0.75, 1.0, 0.7, 0.55, F.body, px);
    g.fillStyle = F.trim;
    g.fillRect(1.9, 1.05, 0.9, 0.06);
    dome(g, 1.05, 1.55, 0.95, "#c8c4bc", px);
    g.fillStyle = "rgba(20,12,8,.85)";
    g.fillRect(0.9, 1.25, 0.3, 0.3);
    // Mast with a cyan beacon and a flag.
    g.strokeStyle = "#8a8a92";
    g.lineWidth = px * 2;
    g.beginPath();
    g.moveTo(2.55, 0.75);
    g.lineTo(2.55, -1.05);
    g.stroke();
    g.fillStyle = F.trim;
    g.beginPath();
    g.arc(2.55, -1.1, 0.08, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = F.light;
    g.beginPath();
    g.moveTo(2.55, -0.95);
    g.lineTo(2.95, -0.85);
    g.lineTo(2.55, -0.72);
    g.fill();
  },
  solar_farm(g, F, px) {
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const x = 0.12 + i * 0.62, y = 0.35 + j * 0.55;
        g.fillStyle = "#14203a";
        g.strokeStyle = "rgba(6,6,10,.95)";
        g.lineWidth = px;
        g.beginPath();
        g.moveTo(x, y + 0.25);
        g.lineTo(x + 0.55, y + 0.25);
        g.lineTo(x + 0.5, y - 0.05);
        g.lineTo(x + 0.05, y - 0.05);
        g.closePath();
        g.fill();
        g.stroke();
        g.strokeStyle = "rgba(90,200,255,.55)";
        g.beginPath();
        g.moveTo(x + 0.1, y + 0.02);
        g.lineTo(x + 0.47, y + 0.02);
        g.stroke();
        g.strokeStyle = "rgba(160,170,190,.4)";
        for (let k = 1; k < 4; k++) {
          g.beginPath();
          g.moveTo(x + k * 0.135, y + 0.25);
          g.lineTo(x + 0.05 + k * 0.11, y - 0.05);
          g.stroke();
        }
      }
    }
    box(g, 1.55, 1.6, 0.35, 0.25, 0.25, "#8a8a92", px);
  },
  ore_processor(g, F, px) {
    // Dock bay at the front, hazard stripes.
    g.fillStyle = "#3a3630";
    g.fillRect(1.05, 1.55, 0.9, 0.45);
    g.fillStyle = "#ffc23a";
    for (let k = 0; k < 6; k++) g.fillRect(1.08 + k * 0.15, 1.55, 0.07, 0.06);
    box(g, 0.15, 0.55, 1.8, 1.0, 0.75, F.body, px);
    g.fillStyle = F.trim;
    g.fillRect(0.2, 1.2, 1.7, 0.06);
    // Hopper and conveyor.
    g.fillStyle = shade(F.dark, 0.1);
    g.strokeStyle = "rgba(10,6,4,.9)";
    g.lineWidth = px;
    g.beginPath();
    g.moveTo(0.35, 0.1);
    g.lineTo(0.95, 0.1);
    g.lineTo(0.8, 0.5);
    g.lineTo(0.5, 0.5);
    g.closePath();
    g.fill();
    g.stroke();
    g.strokeStyle = "#5a5650";
    g.lineWidth = px * 3;
    g.beginPath();
    g.moveTo(1.55, 1.6);
    g.lineTo(0.8, 0.15);
    g.stroke();
    cylinder(g, 2.35, 1.35, 0.3, 0.95, "#a8a49c", px);
    cylinder(g, 2.7, 0.75, 0.24, 0.8, "#a8a49c", px);
    // Smoke stack and smoke.
    box(g, 1.55, 0.35, 0.18, 0.12, 1.25, "#6a6660", px);
    g.fillStyle = "rgba(200,190,180,.45)";
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(1.7 + k * 0.12, -1.05 - k * 0.16, 0.12 + k * 0.05, 0, Math.PI * 2);
      g.fill();
    }
  },
  workers_camp(g, F, px) {
    dome(g, 0.55, 1.3, 0.45, F.light, px, { facets: false });
    dome(g, 1.4, 1.5, 0.42, shade(F.body, 0.1), px, { facets: false });
    dome(g, 1.15, 0.75, 0.36, F.light, px, { facets: false });
    g.fillStyle = "rgba(255,170,60,.9)";
    g.beginPath();
    g.arc(0.95, 1.7, 0.08, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#8a8a92";
    g.lineWidth = px * 1.6;
    g.beginPath();
    g.moveTo(1.8, 1.0);
    g.lineTo(1.8, -0.35);
    g.stroke();
    g.fillStyle = F.trim;
    g.fillRect(1.8, -0.35, 0.36, 0.2);
  },
  machine_shop(g, F, px) {
    box(g, 0.15, 0.45, 2.3, 1.25, 0.85, F.body, px, { top: 0.1 });
    // Arched roof.
    g.fillStyle = shade("#8a8a92", 0.15);
    g.strokeStyle = "rgba(10,6,4,.9)";
    g.lineWidth = px;
    g.beginPath();
    g.moveTo(0.15, 0.45 - 0.85 + 1.25 * 0);
    g.moveTo(0.15, -0.4);
    g.quadraticCurveTo(1.3, -1.0, 2.45, -0.4);
    g.lineTo(2.45, 0.85 - 0.85);
    g.lineTo(0.15, 0.0);
    g.closePath();
    g.fill();
    g.stroke();
    // Roller door with stripes.
    g.fillStyle = "#4a4640";
    g.fillRect(0.8, 1.0, 1.0, 0.7);
    g.strokeStyle = "rgba(160,150,140,.6)";
    for (let k = 1; k < 6; k++) {
      g.beginPath();
      g.moveTo(0.8, 1.0 + k * 0.12);
      g.lineTo(1.8, 1.0 + k * 0.12);
      g.stroke();
    }
    g.fillStyle = F.trim;
    g.fillRect(0.2, 0.95, 0.5, 0.06);
    // Crane arm.
    g.strokeStyle = "#ffc23a";
    g.lineWidth = px * 2.2;
    g.beginPath();
    g.moveTo(2.7, 1.6);
    g.lineTo(2.7, -0.6);
    g.lineTo(1.9, -0.75);
    g.stroke();
  },
  rd_lab(g, F, px) {
    box(g, 0.2, 0.9, 1.6, 0.85, 0.35, "#8a8a92", px);
    dome(g, 1.0, 1.2, 0.72, "#36e0ff", px, { glass: true });
    g.strokeStyle = "#c8c4bc";
    g.lineWidth = px * 1.5;
    g.beginPath();
    g.moveTo(1.65, 1.1);
    g.lineTo(1.65, 0.2);
    g.stroke();
    g.fillStyle = "#e8e4dc";
    g.strokeStyle = "rgba(10,6,4,.9)";
    g.lineWidth = px;
    g.beginPath();
    g.ellipse(1.65, 0.12, 0.26, 0.14, -0.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  },
  battery_fab(g, F, px) {
    box(g, 0.15, 0.45, 2.7, 1.15, 0.7, "#5a5e66", px, { top: 0.15 });
    // Sawtooth roof.
    g.fillStyle = "#9aa0aa";
    g.strokeStyle = "rgba(10,6,4,.9)";
    g.lineWidth = px;
    for (let k = 0; k < 5; k++) {
      const x = 0.15 + k * 0.54;
      g.beginPath();
      g.moveTo(x, 0.45 - 0.7 + 0.35);
      g.lineTo(x + 0.54, -0.25 - 0.3);
      g.lineTo(x + 0.54, 0.1);
      g.closePath();
      g.fill();
      g.stroke();
    }
    // Battery cells glowing along the front.
    for (let k = 0; k < 8; k++) {
      g.fillStyle = k % 2 ? "#36e0ff" : "#7dff9a";
      g.fillRect(0.3 + k * 0.31, 1.2, 0.18, 0.32);
      g.strokeRect(0.3 + k * 0.31, 1.2, 0.18, 0.32);
    }
    g.fillStyle = F.trim;
    g.fillRect(0.2, 1.08, 2.6, 0.06);
  },
  data_centre(g, F, px) {
    box(g, 0.1, 0.9, 1.8, 0.9, 0.3, "#3a3e46", px, { top: 0.05 });
    // Heat vents with an orange glow and rising haze.
    for (const [x, y] of [[0.35, 1.05], [0.85, 1.05], [1.35, 1.05], [0.6, 1.4], [1.1, 1.4]]) {
      g.fillStyle = "#1a1c20";
      g.fillRect(x, y - 0.3, 0.32, 0.2);
      g.fillStyle = "rgba(255,140,40,.85)";
      for (let k = 0; k < 3; k++) g.fillRect(x + 0.03, y - 0.28 + k * 0.065, 0.26, 0.03);
      g.strokeStyle = "rgba(255,200,150,.25)";
      g.lineWidth = px * 1.4;
      g.beginPath();
      g.moveTo(x + 0.16, y - 0.35);
      g.quadraticCurveTo(x + 0.3, y - 0.6, x + 0.12, y - 0.85);
      g.stroke();
    }
    g.fillStyle = "#36e0ff";
    g.fillRect(0.15, 1.72, 1.7, 0.05);
  },
  turret(g, F, px, powered = true) {
    cylinder(g, 0.5, 0.75, 0.38, 0.28, "#8a8a92", px);
    box(g, 0.3, 0.3, 0.4, 0.32, 0.22, F.body, px);
    g.strokeStyle = "#4a4a52";
    g.lineWidth = px * 4;
    g.beginPath();
    g.moveTo(0.5, 0.25);
    g.lineTo(0.95, -0.05);
    g.stroke();
    g.fillStyle = powered ? F.trim : "#ff3a2a";
    g.beginPath();
    g.arc(0.5, 0.05, 0.06, 0, Math.PI * 2);
    g.fill();
  },
  // --- The Iron Compact: black glass, gold trim, branding ----------------------------------------------------------
  compact_hq(g, F, px) {
    box(g, 0.3, 0.5, 1.4, 1.2, 1.9, "#1c1c22", px, { top: 0.25, front: -0.15 });
    // Glass curtain wall: gold mullions and a sky reflection.
    const gl = g.createLinearGradient(0.3, -1.4, 1.7, 1.7);
    gl.addColorStop(0, "rgba(120,160,200,.35)");
    gl.addColorStop(0.5, "rgba(20,20,30,0)");
    gl.addColorStop(1, "rgba(200,170,90,.25)");
    g.fillStyle = gl;
    g.fillRect(0.3, -0.2, 1.4, 1.9);
    g.strokeStyle = F.trim;
    g.lineWidth = px;
    for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(0.3 + k * 0.23, -0.2); g.lineTo(0.3 + k * 0.23, 1.7); g.stroke(); }
    box(g, 1.75, 0.95, 1.1, 0.8, 0.6, "#26262c", px);
    g.fillStyle = F.trim;
    g.fillRect(1.8, 1.3, 1.0, 0.07);
    // Gold crest on the roof.
    g.fillStyle = F.trim;
    g.beginPath();
    g.moveTo(1.0, -1.65);
    g.lineTo(1.25, -1.4);
    g.lineTo(1.0, -1.15);
    g.lineTo(0.75, -1.4);
    g.closePath();
    g.fill();
  },
  gas_plant(g, F, px) {
    cylinder(g, 0.55, 1.4, 0.4, 0.7, "#4a4a52", px);
    cylinder(g, 1.4, 1.2, 0.36, 0.6, "#4a4a52", px);
    g.fillStyle = F.trim;
    g.fillRect(0.2, 0.95, 0.7, 0.06);
    box(g, 1.55, 0.25, 0.15, 0.1, 1.2, "#2a2a30", px);
    // Flare.
    g.fillStyle = "rgba(255,150,40,.9)";
    g.beginPath();
    g.ellipse(1.62, -1.02, 0.1, 0.2, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(255,240,160,.95)";
    g.beginPath();
    g.ellipse(1.62, -0.98, 0.05, 0.1, 0, 0, Math.PI * 2);
    g.fill();
  },
  export_terminal(g, F, px) {
    // A raw-ore stockpile, a gold-trimmed shed, and a shiploader gantry pointing at the sea: the dirt goes out as dirt.
    g.fillStyle = "#8a4a2a";
    g.strokeStyle = "rgba(10,6,4,.9)";
    g.lineWidth = px;
    g.beginPath();
    g.moveTo(0.1, 1.75);
    g.quadraticCurveTo(0.65, 0.6, 1.25, 1.75);
    g.closePath();
    g.fill();
    g.stroke();
    box(g, 1.3, 0.7, 1.55, 1.0, 0.7, "#26262c", px);
    g.fillStyle = F.trim;
    g.fillRect(1.35, 1.15, 1.45, 0.07);
    g.font = "bold 0.22px sans-serif";
    g.fillStyle = F.trim;
    g.fillText("EXPORT", 1.55, 1.55);
    g.strokeStyle = "#b89a50";
    g.lineWidth = px * 3;
    g.beginPath();
    g.moveTo(2.1, 0.6);
    g.lineTo(2.1, -0.6);
    g.lineTo(3.1, -0.9);
    g.stroke();
  },
  security_office(g, F, px) {
    box(g, 0.15, 0.6, 1.7, 1.15, 0.55, "#2a2a30", px);
    g.fillStyle = F.trim;
    for (let k = 0; k < 4; k++) g.fillRect(0.25 + k * 0.42, 1.35, 0.25, 0.08);
    g.fillStyle = "#101014";
    g.fillRect(0.7, 1.25, 0.5, 0.45);
    g.strokeStyle = "#8a8a92";
    g.lineWidth = px * 1.5;
    g.beginPath();
    g.moveTo(1.6, 0.05);
    g.lineTo(1.6, -0.45);
    g.stroke();
    g.fillStyle = "#ff3a2a";
    g.beginPath();
    g.arc(1.6, -0.5, 0.06, 0, Math.PI * 2);
    g.fill();
  },
  motor_pool(g, F, px) {
    box(g, 0.15, 0.4, 2.6, 1.3, 0.8, "#2a2a30", px, { top: 0.15 });
    g.fillStyle = "#14141a";
    for (let k = 0; k < 3; k++) g.fillRect(0.35 + k * 0.8, 1.15, 0.6, 0.55);
    g.fillStyle = F.trim;
    g.fillRect(0.2, 1.0, 2.5, 0.07);
  },
  gun_tower(g, F, px, powered = true) {
    cylinder(g, 0.5, 0.75, 0.36, 0.45, "#2a2a30", px);
    box(g, 0.3, 0.15, 0.4, 0.3, 0.2, "#1c1c22", px);
    g.strokeStyle = F.trim;
    g.lineWidth = px * 4;
    g.beginPath();
    g.moveTo(0.5, 0.1);
    g.lineTo(0.95, -0.2);
    g.stroke();
    g.fillStyle = powered ? F.trim : "#ff3a2a";
    g.beginPath();
    g.arc(0.5, -0.1, 0.06, 0, Math.PI * 2);
    g.fill();
  },
  billboard(g, F, px) {
    g.strokeStyle = "#4a4a52";
    g.lineWidth = px * 3;
    for (const x of [0.4, 1.6]) { g.beginPath(); g.moveTo(x, 0.9); g.lineTo(x, 0.0); g.stroke(); }
    g.fillStyle = "#14141a";
    g.strokeStyle = F.trim;
    g.lineWidth = px * 2;
    g.fillRect(0.05, -0.75, 1.9, 0.8);
    g.strokeRect(0.05, -0.75, 1.9, 0.8);
    g.fillStyle = F.trim;
    g.font = "bold 0.22px sans-serif";
    g.fillText("DIRT IS", 0.3, -0.42);
    g.fillText("FREEDOM", 0.3, -0.14);
  },
};

/** A cached sprite for (type, faction, powered) at about `scale` css px per km. */
function sprite(type, size, faction, scale, powered, quantize) {
  const P = BUCKETS.find((b) => b >= scale * (devicePixelRatio || 1)) || BUCKETS[BUCKETS.length - 1];
  const pic = buildingSprite(type, faction);
  const key = `${type}|${faction}|${P}|${powered ? 1 : 0}|${quantize ? 1 : 0}|${pic ? 1 : 0}`;
  let s = cache.get(key);
  if (s) return s;
  const [w, h] = size;
  if (pic) {
    s = fromPicture(pic, w, h, P, powered, quantize);
    cache.set(key, s);
    return s;
  }
  const cv = document.createElement("canvas");
  cv.width = Math.ceil((w + 2 * PADM + 0.6) * P);
  cv.height = Math.ceil((h + OVER + PADM * 2) * P);
  const g = cv.getContext("2d");
  g.scale(P, P);
  g.translate(PADM, OVER);
  const px = 1 / P;
  pad(g, w, h, px, type.length);
  const F = FACTIONS[faction] || FACTIONS.collective;
  (ART[type] || ((gg) => box(gg, 0.1, 0.3, w - 0.2, h - 0.5, 0.6, F.body, px)))(g, F, px, powered);
  if (quantize) quantize(cv);
  s = { cv, P, ox: PADM, oy: OVER };
  cache.set(key, s);
  return s;
}

/** A generated picture fitted to the footprint: its trimmed width spans the pad, its bottom edge sits on the pad's
 * front edge, and whatever stands taller rises above the footprint. Unpowered buildings are dimmed. */
function fromPicture(pic, w, h, P, powered, quantize) {
  const [bx0, by0, bx1, by1] = pic.bbox;
  const W = (w + 2 * PADM) * P;
  const k = W / (bx1 - bx0);
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(W);
  cv.height = Math.ceil((by1 - by0) * k);
  const g = cv.getContext("2d");
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(pic.img, bx0, by0, bx1 - bx0, by1 - by0, 0, 0, cv.width, cv.height);
  if (!powered) {
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(10,12,24,.45)";
    g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = "source-over";
  }
  if (quantize) quantize(cv);
  return { cv, P, ox: PADM, oy: cv.height / P - (h + PADM) };
}

/** Draw a building (world units, km). `alpha` < 1 for placement ghosts. */
export function drawBuilding(ctx, b, grid, faction, scale, { alpha = 1, quantize = null } = {}) {
  if (hasBuildingArt(b.type)) {
    ctx.save();
    ctx.globalAlpha = alpha;
    drawBuildingV(ctx, 1 / scale, performance.now() / 1000, b.type, grid.ox + b.cx, grid.oy + b.cy, b.w, b.h, factionOf(faction), { powered: b.powered !== false });
    ctx.restore();
    return;
  }
  const s = sprite(b.type, [b.w, b.h], faction, scale, b.powered !== false, quantize);
  const x0 = grid.ox + b.cx, y0 = grid.oy + b.cy;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(s.cv, x0 - s.ox, y0 - s.oy, s.cv.width / s.P, s.cv.height / s.P);
  ctx.restore();
}

/** Ore: glowing crystal seams in each cell that still holds ore, denser where richer. */
const ORE_COL = {
  1: ["#ff6a2a", "#ffc08a", "rgba(255,110,40,"], // iron
  2: ["#c8ffe8", "#ffffff", "rgba(170,255,220,"], // lithium
  3: ["#2ad0a8", "#a8fff0", "rgba(40,220,180,"], // copper
  4: ["#e050ff", "#ffd0ff", "rgba(230,90,255,"], // rare earths
};
function h2(i, s) {
  let h = Math.imul(i + 1, 2654435761) ^ Math.imul(s + 11, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
export function drawOre(ctx, sim, view, explored, t) {
  const g = sim.grid, { amount, kind } = sim.ore;
  const c0 = Math.max(0, Math.floor(view.x0 - g.ox) - 1), c1 = Math.min(g.W - 1, Math.ceil(view.x1 - g.ox));
  const r0 = Math.max(0, Math.floor(view.y0 - g.oy) - 1), r1 = Math.min(g.H - 1, Math.ceil(view.y1 - g.oy));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * g.W + c;
      if (amount[i] <= 0 || !explored[i]) continue;
      const col = ORE_COL[kind[i]] || ORE_COL[1];
      const x = g.ox + c, y = g.oy + r;
      const n = 2 + Math.min(6, Math.floor(amount[i] / 120));
      const pulse = 0.55 + 0.25 * Math.sin(t * 2 + i);
      const glow = ctx.createRadialGradient(x + 0.5, y + 0.5, 0, x + 0.5, y + 0.5, 0.7);
      glow.addColorStop(0, `${col[2]}${(0.32 * pulse).toFixed(3)})`);
      glow.addColorStop(1, `${col[2]}0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(x - 0.2, y - 0.2, 1.4, 1.4);
      for (let k = 0; k < n; k++) {
        const sx = x + 0.15 + h2(i, k) * 0.7, sy = y + 0.2 + h2(i, k + 20) * 0.65, s = 0.06 + h2(i, k + 40) * 0.07;
        ctx.fillStyle = col[0];
        ctx.strokeStyle = "rgba(20,8,4,.8)";
        ctx.lineWidth = 0.012;
        ctx.beginPath();
        ctx.moveTo(sx, sy - s * 1.6);
        ctx.lineTo(sx + s, sy);
        ctx.lineTo(sx, sy + s * 0.5);
        ctx.lineTo(sx - s, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col[1];
        ctx.beginPath();
        ctx.moveTo(sx, sy - s * 1.6);
        ctx.lineTo(sx - s * 0.5, sy - s * 0.2);
        ctx.lineTo(sx, sy);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

/** Placement ghost: the building at half alpha over its footprint, cells green (ok) or red (blocked). */
export function drawGhost(ctx, grid, item, size, cx, cy, ok, faction, scale, quantize) {
  const [w, h] = size;
  ctx.save();
  ctx.fillStyle = ok ? "rgba(60,255,120,.28)" : "rgba(255,50,40,.35)";
  ctx.strokeStyle = ok ? "rgba(120,255,160,.9)" : "rgba(255,90,70,.9)";
  ctx.lineWidth = 2 / scale;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    ctx.fillRect(grid.ox + cx + i + 0.04, grid.oy + cy + j + 0.04, 0.92, 0.92);
    ctx.strokeRect(grid.ox + cx + i + 0.04, grid.oy + cy + j + 0.04, 0.92, 0.92);
  }
  ctx.restore();
  drawBuilding(ctx, { type: item, cx, cy, w, h, powered: true }, grid, faction, scale, { alpha: 0.6, quantize });
}

/** A building's portrait for the sidebar build icons (a canvas). */
export function buildingIcon(type, size, faction, px = 64, quantize = null) {
  const [w, h] = size;
  if (hasBuildingArt(type)) {
    // The vector art, framed on a dark card.
    const cv = document.createElement("canvas");
    cv.width = px * 2; cv.height = Math.round(px * 0.75) * 2;
    const g = cv.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 0, cv.height);
    grd.addColorStop(0, "#12304a"); grd.addColorStop(1, "#061222");
    g.fillStyle = grd; g.fillRect(0, 0, cv.width, cv.height);
    // Draw it large on a scratch canvas, find what it actually covers (towers, chimneys, flags), and fit that to the
    // card, so a 1x1 turret fills its icon as well as a 3x2 office does.
    const S = 64, pad = 3, scratch = document.createElement("canvas");
    scratch.width = Math.ceil((w + 2 * pad) * S); scratch.height = Math.ceil((h + 2 * pad) * S);
    const sg = scratch.getContext("2d", { willReadFrequently: true });
    sg.setTransform(S, 0, 0, S, pad * S, pad * S);
    drawBuildingV(sg, 1 / S, 1.2, type, 0, 0, w, h, factionOf(faction), {});
    const d = sg.getImageData(0, 0, scratch.width, scratch.height).data;
    let x0 = scratch.width, y0 = scratch.height, x1 = -1, y1 = -1;
    for (let y = 0; y < scratch.height; y++) for (let x = 0; x < scratch.width; x++) {
      if (d[(y * scratch.width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return cv;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, m = 0.1;
    const k = Math.min((cv.width * (1 - 2 * m)) / bw, (cv.height * (1 - 2 * m)) / bh);
    g.imageSmoothingQuality = "high";
    g.drawImage(scratch, x0, y0, bw, bh, (cv.width - bw * k) / 2, (cv.height - bh * k) / 2, bw * k, bh * k);
    return cv;
  }
  const cv = document.createElement("canvas");
  cv.width = px;
  cv.height = Math.round(px * 0.75);
  const g = cv.getContext("2d");
  const s = Math.min(cv.width / (w + 0.8), cv.height / (h + OVER + 0.4));
  g.fillStyle = "#2a3a2a";
  g.fillRect(0, 0, cv.width, cv.height);
  const sky = g.createLinearGradient(0, 0, 0, cv.height);
  sky.addColorStop(0, "#3a5a6a");
  sky.addColorStop(1, "#8a6a4a");
  g.fillStyle = sky;
  g.fillRect(0, 0, cv.width, cv.height);
  const pic = buildingSprite(type, faction);
  if (pic) {
    const [bx0, by0, bx1, by1] = pic.bbox;
    const k = Math.min((cv.width - 4) / (bx1 - bx0), (cv.height - 4) / (by1 - by0));
    const dw = (bx1 - bx0) * k, dh = (by1 - by0) * k;
    g.imageSmoothingQuality = "high";
    g.drawImage(pic.img, bx0, by0, bx1 - bx0, by1 - by0, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    if (quantize) quantize(cv);
    return cv;
  }
  g.save();
  g.translate((cv.width - w * s) / 2, (cv.height - h * s) / 2 + OVER * s * 0.55);
  g.scale(s, s);
  pad(g, w, h, 1 / s, type.length);
  (ART[type] || (() => {}))(g, FACTIONS[faction] || FACTIONS.collective, 1 / s, true);
  g.restore();
  if (quantize) quantize(cv);
  return cv;
}
