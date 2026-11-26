// Battle units, drawn in code each frame (world units, km): small, crisp ¾ top-down figures with bold faction
// accents, as in the period RTS look. Spec rule: no faction is a race. Every infantry figure gets its own skin tone
// from a varied ramp (seeded by unit id), on every side; factions differ by uniform, colours and kit only.

export const SKIN_TONES = ["#3b2219", "#4f2d1f", "#6b3d27", "#85502f", "#9c6440", "#b47a52", "#c98f65", "#dca57d", "#ecc19a", "#f6d6b8"];

export const FACTIONS = {
  // The Collective: rust and ochre leather, welded steel, neon cyan trim.
  collective: { body: "#b8502a", dark: "#6a2a14", light: "#e88a52", trim: "#36e0ff", metal: "#8a8a92" },
  // The Iron Compact: black glass and gold.
  compact: { body: "#26262c", dark: "#0e0e12", light: "#5a5a66", trim: "#e0b040", metal: "#b89a50" },
  // The Deep Seam: the Compact's hardliners, darker still, with ember-orange trim (bunkers and drill rigs).
  deepseam: { body: "#16141a", dark: "#060508", light: "#3a3442", trim: "#e0582a", metal: "#6a6058" },
};

const idHash = (id, s = 0) => {
  let h = Math.imul(id + 1, 2654435761) ^ Math.imul(s + 7, 40503);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
import { unitSprite, walkFrames } from "./sprites.js";
import { drawUnitV } from "./vunits.js";
import { factionOf } from "./vector.js";

// How big a generated unit picture is drawn: its 128 px canvas spans this many unit radii.
const SPRITE_SPAN = { infantry: 6, vehicle: 3.4, drone: 4.6 };

export const skinOf = (id) => SKIN_TONES[Math.floor(idHash(id, 3) * SKIN_TONES.length)];

/** Draw one unit at (x, y) facing `dir` (rad). px = one css pixel in km (so outlines stay one pixel wide). */
export function drawUnit(ctx, e, x, y, faction, px, t) {
  // The vector art (vunits.js) first; the old code art below is only a fallback.
  if (drawUnitV(ctx, px, t, e, x, y, factionOf(faction), { skin: Math.floor(idHash(e.id, 3) * 8) })) return;
  const F = FACTIONS[faction] || FACTIONS.collective;
  // Never smaller than a few pixels, so units stay readable zoomed out.
  const r = Math.max(e.radius, px * (e.kind === "infantry" ? 3.2 : 5));
  ctx.save();
  ctx.translate(x, y);
  // Drop shadow to the south-east.
  ctx.fillStyle = "rgba(20,8,2,.35)";
  ctx.beginPath();
  ctx.ellipse(r * 0.25, r * 0.35, r * 0.95, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  // Walk cycles play while a unit moves (drones always: rotors), each unit at its own phase.
  const nf = walkFrames(e.type);
  const fps = e.kind === "infantry" ? 10 : 12;
  const frame = nf && (e.moving || e.kind === "drone") ? Math.floor(t * fps + idHash(e.id, 5) * nf) % nf : -1;
  const pic = unitSprite(e.type, e.dir ?? 0, idHash(e.id, 3), faction, frame);
  if (pic) {
    const span = r * (SPRITE_SPAN[e.kind] || SPRITE_SPAN.vehicle);
    const hover = e.kind === "drone" ? r * (0.9 + 0.12 * Math.sin(t * 6 + e.id)) : 0;
    // Without a walk cycle, a moving unit at least bobs (vehicles: a rough-ground judder).
    const bob = !e.moving || frame >= 0 ? 0
      : e.kind === "infantry" ? Math.abs(Math.sin(t * 12 + e.id)) * r * 0.08 : Math.abs(Math.sin(t * 23 + e.id)) * r * 0.025;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(pic.img, -span / 2, -span / 2 - hover - bob, span, span * (pic.img.height / pic.img.width));
  } else if (e.type === "lobbyist") drawLobbyist(ctx, e, r, F, px, t);
  else if (e.kind === "infantry") drawSoldier(ctx, e, r, F, px, t);
  else if (e.kind === "drone") drawDrone(ctx, e, r, F, px, t);
  else drawVehicle(ctx, e, r, F, px);
  ctx.restore();
}

function drawSoldier(ctx, e, r, F, px, t) {
  const walk = e.moving ? Math.sin(t * 12 + e.id) * 0.18 : 0;
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(10,4,2,.9)";
  // Legs.
  ctx.fillStyle = F.dark;
  ctx.fillRect(-r * 0.32, -r * 0.1 + walk * r, r * 0.26, r * 0.62);
  ctx.fillRect(r * 0.06, -r * 0.1 - walk * r, r * 0.26, r * 0.62);
  // Torso: faction jacket, trim stripe.
  ctx.beginPath();
  ctx.roundRect(-r * 0.42, -r * 0.82, r * 0.84, r * 0.8, r * 0.14);
  ctx.fillStyle = e.type === "heavy_infantry" ? F.dark : F.body;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = F.trim;
  ctx.fillRect(-r * 0.42, -r * 0.5, r * 0.84, Math.max(px, r * 0.12));
  // Weapon held across the body, in the facing direction's side.
  ctx.strokeStyle = F.metal;
  ctx.lineWidth = Math.max(px, r * 0.14);
  const side = Math.cos(e.dir) >= 0 ? 1 : -1;
  ctx.beginPath();
  ctx.moveTo(-r * 0.2 * side, -r * 0.45);
  ctx.lineTo(r * 0.75 * side, -r * 0.62);
  ctx.stroke();
  // Head: the unit's own skin tone, under a helmet or cap.
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(10,4,2,.9)";
  ctx.beginPath();
  ctx.arc(0, -r * 1.05, r * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = e.skin || skinOf(e.id);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -r * 1.12, r * 0.31, Math.PI * 1.05, Math.PI * 1.95);
  ctx.fillStyle = e.type === "heavy_infantry" ? "#1a1a1e" : F.dark;
  ctx.fill();
}

function drawVehicle(ctx, e, r, F, px) {
  const L = e.type === "mobile_camp" ? 1.45 : e.type === "war_rig" || e.type === "haul_crawler" || e.type === "armoured_truck" ? 1.25 : 1.0;
  ctx.rotate(e.dir);
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(8,4,2,.95)";
  // Wheels / tracks.
  ctx.fillStyle = "#1c1814";
  for (const s of [-1, 1]) ctx.fillRect(-r * L, s * r * 0.62 - r * 0.16, r * L * 2, r * 0.32);
  // Hull with a top-lit gradient.
  const g = ctx.createLinearGradient(0, -r * 0.6, 0, r * 0.6);
  g.addColorStop(0, F.light);
  g.addColorStop(0.45, F.body);
  g.addColorStop(1, F.dark);
  ctx.beginPath();
  ctx.roundRect(-r * L * 0.95, -r * 0.55, r * L * 1.9, r * 1.1, r * 0.18);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.stroke();
  // Cab at the front, trim lights.
  ctx.beginPath();
  ctx.roundRect(r * L * 0.35, -r * 0.42, r * L * 0.5, r * 0.84, r * 0.1);
  ctx.fillStyle = F.dark;
  ctx.fill();
  ctx.fillStyle = "rgba(180,230,255,.75)";
  ctx.fillRect(r * L * 0.62, -r * 0.3, r * L * 0.14, r * 0.6);
  ctx.fillStyle = F.trim;
  ctx.fillRect(-r * L * 0.9, -r * 0.08, r * L * 1.2, Math.max(px, r * 0.16));
  if (e.type === "war_rig") {
    // The art-car war rig: a flame cannon on the back and a row of welded spikes.
    ctx.fillStyle = F.metal;
    ctx.beginPath();
    ctx.arc(-r * L * 0.35, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = F.metal;
    ctx.lineWidth = Math.max(px, r * 0.16);
    ctx.beginPath();
    ctx.moveTo(-r * L * 0.35, 0);
    ctx.lineTo(r * L * 0.4, 0);
    ctx.stroke();
    ctx.fillStyle = "#ffb43a";
    for (let k = -2; k <= 2; k++) ctx.fillRect(-r * L * 0.95 + (k + 2) * r * 0.38, -r * 0.7, r * 0.1, r * 0.16);
  } else if (e.type === "armoured_truck" || e.type === "haul_crawler") {
    ctx.fillStyle = e.type === "armoured_truck" ? F.trim : F.metal; // the Compact's gold-trimmed ore bin
    ctx.fillRect(-r * L * 0.85, -r * 0.4, r * L * 1.05, r * 0.8);
    ctx.strokeRect(-r * L * 0.85, -r * 0.4, r * L * 1.05, r * 0.8);
    // The load shows as a heap of ore in the bin, glowing with the kind it carries.
    const load = e.job ? e.job.load / (e.capacity || 200) : 0;
    if (load > 0.02) {
      ctx.fillStyle = "#ff7a3a";
      ctx.beginPath();
      ctx.ellipse(-r * L * 0.32, 0, r * L * 0.45 * Math.sqrt(load), r * 0.32 * Math.sqrt(load), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (e.type === "drill_tank") {
    // The drill-tank: a tracked hull with a big rotating drill head out front.
    ctx.fillStyle = F.metal;
    ctx.beginPath();
    ctx.moveTo(r * L * 0.9, -r * 0.35);
    ctx.lineTo(r * L * 1.55, 0);
    ctx.lineTo(r * L * 0.9, r * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(20,10,6,.7)";
    for (let k = 1; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(r * L * (0.9 + k * 0.15), -r * 0.35 * (1 - k * 0.22));
      ctx.lineTo(r * L * (0.98 + k * 0.15), r * 0.35 * (1 - k * 0.22));
      ctx.stroke();
    }
  } else if (e.type === "mobile_camp") {
    // The mobile camp: a long flatbed with the Site Office's folded dome and its mast.
    ctx.fillStyle = "#c8c4bc";
    ctx.beginPath();
    ctx.arc(-r * L * 0.3, 0, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "rgba(20,10,6,.5)";
    ctx.beginPath();
    ctx.moveTo(-r * L * 0.3 - r * 0.5, 0);
    ctx.lineTo(-r * L * 0.3 + r * 0.5, 0);
    ctx.moveTo(-r * L * 0.3, -r * 0.5);
    ctx.lineTo(-r * L * 0.3, r * 0.5);
    ctx.stroke();
    ctx.fillStyle = F.trim;
    ctx.fillRect(r * L * 0.1, -r * 0.08, r * 0.5, r * 0.16);
  }
}

/** C&C-style selection: white corner brackets around the unit and a health pip bar above it. */
export function drawSelection(ctx, e, x, y, px, hpFrac = 1, colour = "#ffffff") {
  const r = Math.max(e.radius, px * (e.kind === "infantry" ? 3.2 : 5)) * 1.35;
  const L = r * 0.45;
  ctx.save();
  ctx.translate(x, y - r * 0.2);
  ctx.strokeStyle = colour;
  ctx.lineWidth = px * 1.2;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(sx * r, sy * r + -sy * L);
    ctx.lineTo(sx * r, sy * r);
    ctx.lineTo(sx * r + -sx * L, sy * r);
  }
  ctx.stroke();
  const bw = r * 2, bh = Math.max(px * 3, r * 0.16);
  ctx.fillStyle = "#000";
  ctx.fillRect(-r - px, -r - bh - px * 3, bw + px * 2, bh + px * 2);
  ctx.fillStyle = hpFrac > 0.5 ? "#36e05a" : hpFrac > 0.25 ? "#ffc23a" : "#ff3a2a";
  ctx.fillRect(-r, -r - bh - px * 2, bw * hpFrac, bh);
  ctx.restore();
}

/** The lobbyist: a dark suit, a gold tie and a briefcase. Unarmed. */
function drawLobbyist(ctx, e, r, F, px, t) {
  const walk = e.moving ? Math.sin(t * 12 + e.id) * 0.18 : 0;
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(10,4,2,.9)";
  ctx.fillStyle = "#101014";
  ctx.fillRect(-r * 0.3, -r * 0.1 + walk * r, r * 0.24, r * 0.62);
  ctx.fillRect(r * 0.06, -r * 0.1 - walk * r, r * 0.24, r * 0.62);
  ctx.beginPath();
  ctx.roundRect(-r * 0.4, -r * 0.82, r * 0.8, r * 0.8, r * 0.12);
  ctx.fillStyle = "#1c1c26";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#f0ece4";
  ctx.fillRect(-r * 0.1, -r * 0.8, r * 0.2, r * 0.3);
  ctx.fillStyle = F.trim;
  ctx.fillRect(-r * 0.05, -r * 0.78, r * 0.1, r * 0.42);
  ctx.fillStyle = "#5a3a20";
  ctx.fillRect(r * 0.42, -r * 0.3, r * 0.42, r * 0.32);
  ctx.strokeRect(r * 0.42, -r * 0.3, r * 0.42, r * 0.32);
  ctx.beginPath();
  ctx.arc(0, -r * 1.05, r * 0.3, 0, Math.PI * 2);
  ctx.fillStyle = e.skin || skinOf(e.id);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -r * 1.14, r * 0.3, Math.PI * 1.1, Math.PI * 1.9);
  ctx.fillStyle = "#2a2016";
  ctx.fill();
}

/** A branded drone: four rotors round a gold-logo hull, hovering (its shadow sits below, the hull bobs). */
function drawDrone(ctx, e, r, F, px, t) {
  const hover = r * (1.2 + 0.15 * Math.sin(t * 6 + e.id));
  ctx.translate(0, -hover);
  ctx.rotate(e.dir);
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(8,4,2,.95)";
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    ctx.strokeStyle = "#4a4a52";
    ctx.lineWidth = Math.max(px, r * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(dx * r * 0.7, dy * r * 0.7);
    ctx.stroke();
    ctx.fillStyle = "rgba(200,200,210,.35)";
    ctx.beginPath();
    ctx.arc(dx * r * 0.7, dy * r * 0.7, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.lineWidth = px;
  ctx.strokeStyle = "rgba(8,4,2,.95)";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = F.body;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = F.trim;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.22);
  ctx.lineTo(r * 0.2, 0);
  ctx.lineTo(0, r * 0.22);
  ctx.lineTo(-r * 0.2, 0);
  ctx.closePath();
  ctx.fill();
}
