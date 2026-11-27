// Placeholder cutscene stills and leader portraits, drawn in code (spec "Cutscenes": Nick generates the real stills
// from the shot lists in the scenario files; until then these keep the player testable). Each still is a moody
// B-movie composition in a 16:10 frame; the VHS filter (vhs.js) does the rest. Every cast member is fictional, and
// crowds mix skin tones (spec satire rules).

import { hash01 } from "./vhs.js";

const SKIN = ["#3b2219", "#5a3322", "#7a4a2e", "#9c6440", "#b47a52", "#c98f65", "#dca57d", "#ecc19a"];

function bg(g, w, h, top, bottom) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, top);
  gr.addColorStop(1, bottom);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}
function glow(g, x, y, r, col, a = 1) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, col.replace("A", a));
  gr.addColorStop(1, col.replace("A", 0));
  g.fillStyle = gr;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
}
function vignette(g, w, h, k = 0.75) {
  const gr = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.7);
  gr.addColorStop(0, "rgba(0,0,0,0)");
  gr.addColorStop(1, `rgba(0,0,0,${k})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

/** A head-and-shoulders figure seen from behind or the front, centred at x with its head at y; s = head radius. */
function figure(g, x, y, s, { skin, coat = "#222", hat = null, back = false, glowCol = null }) {
  g.fillStyle = coat;
  g.beginPath();
  g.moveTo(x - s * 2.6, y + s * 5);
  g.quadraticCurveTo(x - s * 2.4, y + s * 1.6, x - s * 0.9, y + s * 1.2);
  g.lineTo(x + s * 0.9, y + s * 1.2);
  g.quadraticCurveTo(x + s * 2.4, y + s * 1.6, x + s * 2.6, y + s * 5);
  g.fill();
  g.fillStyle = skin;
  g.fillRect(x - s * 0.4, y + s * 0.6, s * 0.8, s * 0.8);
  g.beginPath();
  g.ellipse(x, y, s * 0.85, s, 0, 0, Math.PI * 2);
  g.fill();
  if (back) {
    g.fillStyle = "#1a1210";
    g.beginPath();
    g.ellipse(x, y - s * 0.1, s * 0.88, s * 0.95, 0, 0, Math.PI * 2);
    g.fill();
  }
  if (hat) {
    g.fillStyle = hat;
    g.beginPath();
    g.ellipse(x, y - s * 0.45, s * 1.05, s * 0.7, 0, Math.PI, 0);
    g.fill();
    g.fillRect(x - s * 1.25, y - s * 0.5, s * 2.5, s * 0.22);
  }
  if (glowCol) {
    g.strokeStyle = glowCol;
    g.lineWidth = Math.max(1, s * 0.12);
    g.beginPath();
    g.ellipse(x, y + s * 0.2, s * 2.4, s * 3.2, 0, Math.PI * 1.15, Math.PI * 1.85);
    g.stroke();
  }
}

/** Leader portraits (briefing hologram and cutscenes). who: "harrow" | "foreman" | "core". */
export function drawPortrait(g, w, h, who, t = 0) {
  if (who === "core") return drawCoreEye(g, w, h, t);
  bg(g, w, h, who === "foreman" ? "#140806" : "#06202c", who === "foreman" ? "#2a0e06" : "#02080e");
  const cx = w / 2, cy = h * 0.42, s = Math.min(w, h) * 0.2;
  if (who === "harrow") {
    // Doc Harrow, the Collective's chief engineer: a patched oilskin coat, a scruffy dark beard, goggles up, a rough grin.
    glow(g, cx, cy, s * 4, "rgba(54,224,255,A)", 0.35);
    g.fillStyle = "#6a4a2a"; // the oilskin coat
    g.beginPath();
    g.moveTo(cx - s * 2.8, h);
    g.quadraticCurveTo(cx - s * 2.6, cy + s * 1.6, cx - s * 0.9, cy + s * 1.15);
    g.lineTo(cx + s * 0.9, cy + s * 1.15);
    g.quadraticCurveTo(cx + s * 2.6, cy + s * 1.6, cx + s * 2.8, h);
    g.fill();
    g.fillStyle = "#5a2a14"; // leather under the coat
    g.beginPath();
    g.moveTo(cx - s * 0.7, cy + s * 1.2);
    g.lineTo(cx + s * 0.7, cy + s * 1.2);
    g.lineTo(cx + s * 0.4, h);
    g.lineTo(cx - s * 0.4, h);
    g.fill();
    g.fillStyle = "#36e0ff";
    g.fillRect(cx - s * 2.2, cy + s * 2.6, s * 0.9, s * 0.12); // a cyan patch on the sleeve
    g.fillStyle = SKIN[4];
    g.fillRect(cx - s * 0.38, cy + s * 0.6, s * 0.76, s * 0.7);
    g.beginPath();
    g.ellipse(cx, cy, s * 0.82, s, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2a1c14"; // a wiry dark mop
    g.beginPath();
    g.ellipse(cx, cy - s * 0.48, s * 0.98, s * 0.7, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = "#4a4440"; // the scruffy dark beard
    g.beginPath();
    g.ellipse(cx, cy + s * 0.55, s * 0.78, s * 0.55, 0, 0, Math.PI);
    g.fill();
    g.fillStyle = "#2a2a30"; // welding goggles pushed up
    g.fillRect(cx - s * 0.8, cy - s * 0.62, s * 1.6, s * 0.3);
    g.fillStyle = "#ff8a3a";
    for (const dx of [-0.42, 0.42]) { g.beginPath(); g.arc(cx + dx * s, cy - s * 0.47, s * 0.2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "#120806";
    for (const dx of [-0.32, 0.32]) g.fillRect(cx + dx * s - s * 0.1, cy + s * 0.02, s * 0.2, s * 0.08);
    g.fillRect(cx - s * 0.25, cy + s * 0.5, s * 0.5, s * 0.06);
  } else {
    // The Foreman of the Deep Seam: black hard hat, ember visor, face half in shadow.
    glow(g, cx, cy, s * 4, "rgba(224,88,42,A)", 0.4);
    figure(g, cx, cy, s, { skin: SKIN[4], coat: "#141218" });
    g.fillStyle = "#0a0a0c";
    g.beginPath();
    g.ellipse(cx, cy - s * 0.42, s * 1.1, s * 0.75, 0, Math.PI, 0);
    g.fill();
    g.fillRect(cx - s * 1.35, cy - s * 0.46, s * 2.7, s * 0.24);
    g.fillStyle = "#e0582a";
    g.fillRect(cx - s * 0.85, cy - s * 0.15, s * 1.7, s * 0.26); // the visor
    g.fillStyle = "rgba(0,0,0,.45)";
    g.fillRect(cx, cy - s, s, s * 2.2);
    g.fillStyle = "#e0582a"; // the Deep Seam's mark on the chest: a drill bit
    g.beginPath();
    g.moveTo(cx - s * 0.35, cy + s * 2.1);
    g.lineTo(cx + s * 0.35, cy + s * 2.1);
    g.lineTo(cx, cy + s * 3.1);
    g.fill();
  }
  // Hologram scan bands.
  g.fillStyle = who === "foreman" ? "rgba(255,120,60,.08)" : "rgba(54,224,255,.08)";
  for (let y = 0; y < h; y += 6) g.fillRect(0, y, w, 2);
  vignette(g, w, h, 0.6);
}

function drawCoreEye(g, w, h, t) {
  bg(g, w, h, "#05000a", "#12001a");
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.34;
  glow(g, cx, cy, R * 2.2, "rgba(255,40,200,A)", 0.5);
  for (let k = 0; k < 6; k++) {
    g.strokeStyle = `rgba(255,${60 + k * 30},220,${0.8 - k * 0.1})`;
    g.lineWidth = R * 0.06;
    g.beginPath();
    g.arc(cx, cy, R * (1 - k * 0.12), t * (0.5 + k * 0.2) + k, t * (0.5 + k * 0.2) + k + Math.PI * (1.1 + k * 0.1));
    g.stroke();
  }
  glow(g, cx, cy, R * 0.45, "rgba(255,255,255,A)", 0.95);
  g.fillStyle = "#1a0010";
  g.beginPath();
  g.ellipse(cx, cy, R * 0.08, R * 0.3, 0, 0, Math.PI * 2);
  g.fill();
}

const STILLS = {
  vault(g, w, h) {
    bg(g, w, h, "#1a1408", "#050302");
    const cx = w * 0.52, cy = h * 0.5, R = h * 0.36;
    glow(g, cx + R * 0.3, cy, R * 1.8, "rgba(255,190,80,A)", 0.55);
    g.fillStyle = "#2a2418"; // the door, swung half open
    g.beginPath();
    g.ellipse(cx - R * 0.25, cy, R * 0.55, R, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#b8963a";
    g.lineWidth = R * 0.06;
    for (let k = 1; k < 4; k++) { g.beginPath(); g.ellipse(cx - R * 0.25, cy, R * 0.55 * (k / 4), R * (k / 4), 0, 0, Math.PI * 2); g.stroke(); }
    const beam = g.createLinearGradient(cx + R * 0.3, 0, w, 0); // light pouring out of the gap
    beam.addColorStop(0, "rgba(255,246,210,.95)");
    beam.addColorStop(1, "rgba(255,200,110,.05)");
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(cx + R * 0.3, cy - R);
    g.lineTo(w, cy - R * 1.4);
    g.lineTo(w, cy + R * 1.4);
    g.lineTo(cx + R * 0.3, cy + R);
    g.fill();
    glow(g, cx + R * 0.35, cy, R * 0.9, "rgba(255,255,230,A)", 0.9);
    for (let k = 0; k < 40; k++) { // dust and rubble
      g.fillStyle = `rgba(120,100,70,${0.4 + hash01(k, 1) * 0.5})`;
      g.fillRect(hash01(k, 2) * w, h * 0.78 + hash01(k, 3) * h * 0.22, 4 + hash01(k, 4) * 14, 3 + hash01(k, 5) * 8);
    }
    vignette(g, w, h);
  },
  server_hall(g, w, h) {
    bg(g, w, h, "#0a0204", "#140408");
    const vx = w / 2, vy = h * 0.42;
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 9; k++) {
        const d = 1 - k / 10, x = vx + side * (w * 0.5 * d), y0 = vy - h * 0.45 * d, y1 = vy + h * 0.5 * d;
        g.fillStyle = `rgb(${18 + k * 2},${14 + k},${16 + k})`;
        g.fillRect(Math.min(x, x - side * w * 0.05 * d), y0, w * 0.05 * d, y1 - y0);
        for (let j = 0; j < 12; j++) {
          g.fillStyle = hash01(k * 12 + j, side + 3) > 0.35 ? "#ff3a20" : "#e0b040";
          g.fillRect(x - side * w * 0.03 * d, y0 + (y1 - y0) * (j + 0.5) / 12, Math.max(2, 4 * d), Math.max(1, 3 * d));
        }
      }
    }
    glow(g, vx, vy, h * 0.4, "rgba(255,60,30,A)", 0.5);
    vignette(g, w, h);
  },
  foreman(g, w, h, t) { drawPortrait(g, w, h, "foreman", t); },
  harrow(g, w, h, t) { drawPortrait(g, w, h, "harrow", t); },
  core_eye(g, w, h, t) { drawCoreEye(g, w, h, t); },
  countdown(g, w, h, t, shot) {
    bg(g, w, h, "#100004", "#000");
    g.strokeStyle = "#5a0a14";
    for (let y = 0; y < h; y += 10) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.fillStyle = "#ff2a3a";
    g.textAlign = "center";
    g.font = `bold ${Math.round(h * 0.09)}px sans-serif`;
    g.fillText(shot?.caption || "CORE ZERO NODE", w / 2, h * 0.32);
    g.font = `bold ${Math.round(h * 0.34)}px monospace`;
    g.fillText(shot?.digits || "29:59", w / 2, h * 0.7);
    glow(g, w / 2, h * 0.58, h * 0.6, "rgba(255,40,60,A)", 0.25);
    vignette(g, w, h);
  },
  camp(g, w, h) {
    bg(g, w, h, "#f2a35a", "#5a2410");
    glow(g, w * 0.7, h * 0.55, h * 0.5, "rgba(255,230,160,A)", 0.9);
    g.fillStyle = "#7a2e14";
    g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = "#3a1408";
    for (const [x, r] of [[0.28, 0.12], [0.42, 0.09], [0.53, 0.07]]) { g.beginPath(); g.arc(w * x, h * 0.62, h * r, Math.PI, 0); g.fill(); }
    g.fillRect(w * 0.6, h * 0.36, 3, h * 0.26);
    g.fillStyle = "#36e0ff";
    g.fillRect(w * 0.6 + 3, h * 0.36, w * 0.05, h * 0.035);
    for (let k = 0; k < 5; k++) figure(g, w * (0.16 + k * 0.08), h * 0.72, h * 0.035, { skin: SKIN[(k * 3) % SKIN.length], coat: "#2a140a", back: true });
    vignette(g, w, h, 0.5);
  },
  war_room(g, w, h) {
    bg(g, w, h, "#02101a", "#000");
    // The hologram table: the Pilbara coast in cyan.
    g.fillStyle = "#0a2a36";
    g.beginPath();
    g.ellipse(w / 2, h * 0.68, w * 0.36, h * 0.12, 0, 0, Math.PI * 2);
    g.fill();
    glow(g, w / 2, h * 0.5, h * 0.42, "rgba(54,224,255,A)", 0.45);
    g.strokeStyle = "#36e0ff";
    g.lineWidth = 2;
    g.beginPath();
    for (let k = 0; k <= 40; k++) {
      const x = w * 0.25 + (w * 0.5 * k) / 40, y = h * 0.44 + Math.sin(k * 0.7) * h * 0.03 - (k > 20 ? (k - 20) * 0.004 * h : 0);
      if (k) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
    g.fillStyle = "#ff5cd0";
    g.fillRect(w * 0.62, h * 0.4, 8, 8); // the terminal, marked
    for (let k = 0; k < 6; k++) {
      const x = w * (0.14 + k * 0.145), side = k < 3 ? -1 : 1;
      figure(g, x, h * 0.62 - Math.abs(k - 2.5) * h * 0.02, h * 0.05, { skin: SKIN[(k * 5 + 1) % SKIN.length], coat: k % 2 ? "#5a2a14" : "#e0ded6", back: true, glowCol: side ? "rgba(54,224,255,.5)" : null });
    }
    vignette(g, w, h);
  },
  furnace(g, w, h) {
    bg(g, w, h, "#1a0800", "#000");
    glow(g, w * 0.55, h * 0.55, h * 0.7, "rgba(255,140,30,A)", 0.85);
    g.fillStyle = "#2a1408";
    g.fillRect(w * 0.35, h * 0.2, w * 0.4, h * 0.7);
    g.fillStyle = "#ffcf60";
    g.fillRect(w * 0.42, h * 0.45, w * 0.26, h * 0.3);
    glow(g, w * 0.55, h * 0.6, h * 0.25, "rgba(255,255,200,A)", 0.9);
    figure(g, w * 0.22, h * 0.6, h * 0.07, { skin: SKIN[1], coat: "#120806", back: true });
    vignette(g, w, h);
  },
  both_burn(g, w, h, t) {
    bg(g, w, h, "#2a0016", "#0a0004");
    for (let k = 0; k < 14; k++) {
      const x = hash01(k, 11) * w, bw = w * (0.04 + hash01(k, 12) * 0.06), bh = h * (0.15 + hash01(k, 13) * 0.3);
      g.fillStyle = k % 2 ? "#141014" : "#3a1a10";
      g.fillRect(x, h * 0.8 - bh, bw, bh);
      glow(g, x + bw / 2, h * 0.8 - bh, h * 0.18, "rgba(255,120,40,A)", 0.7);
    }
    g.fillStyle = "#120806";
    g.fillRect(0, h * 0.8, w, h * 0.2);
    g.strokeStyle = "rgba(255,60,210,.9)"; // beams from the sky
    g.lineWidth = 4;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(w * 0.5, -10); g.lineTo(w * (0.1 + k * 0.27), h * 0.7); g.stroke(); }
    vignette(g, w, h);
  },
  blank(g, w, h) { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); },
};

export const STILL_KEYS = Object.keys(STILLS);

/** Paint placeholder still `key` (unknown keys get a labelled card) into a w×h canvas context. */
export function drawStill(g, w, h, key, t = 0, shot = null) {
  g.save();
  (STILLS[key] || ((gg) => { bg(gg, w, h, "#222", "#000"); gg.fillStyle = "#888"; gg.font = "20px sans-serif"; gg.fillText(key, 20, 40); }))(g, w, h, t, shot);
  g.restore();
}
