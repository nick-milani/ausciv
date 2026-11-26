// The battle sidebar (spec "Period look" / M3): bevelled metal on the right; the radar minimap on top, a credits
// counter, power and Compute meters, the "Export raw ore" lever, then tabs (Buildings, Defences, Infantry, Vehicles,
// Research) over a grid of build icons: a rendered picture, the name and the price; a clock-wipe shows progress and a
// finished building flashes READY until it is placed. Left click = build / place; right click = cancel and refund.
import { buildingIcon } from "./buildings.js";
import { drawUnit } from "./units.js";
import { unitSprite } from "./sprites.js";

export const SIDEBAR_W = 264;
const TABS = [["buildings", "Build"], ["defences", "Defend"], ["infantry", "Crew"], ["vehicles", "Vehicles"], ["research", "Research"]];

const ground = { 0: [22, 70, 110], 1: [50, 170, 180], 2: [240, 232, 210], 3: [200, 182, 150], 4: [176, 92, 46], 5: [146, 118, 62], 6: [216, 182, 130], 7: [130, 72, 40], 8: [70, 40, 26] };

function unitIcon(type, faction, px = 64, quantize = null) {
  const cv = document.createElement("canvas");
  cv.width = px;
  cv.height = Math.round(px * 0.75);
  const g = cv.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, cv.height);
  sky.addColorStop(0, "#3a5a6a");
  sky.addColorStop(1, "#8a6a4a");
  g.fillStyle = sky;
  g.fillRect(0, 0, cv.width, cv.height);
  const pic = unitSprite(type, Math.PI / 4, 0.5, faction); // facing south-east, the middle skin variant
  if (pic) {
    const [x0, y0, x1, y1] = pic.bbox;
    const k = Math.min((cv.width - 6) / (x1 - x0), (cv.height - 6) / (y1 - y0));
    const dw = (x1 - x0) * k, dh = (y1 - y0) * k;
    g.imageSmoothingQuality = "high";
    g.drawImage(pic.img, x0, y0, x1 - x0, y1 - y0, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
    if (quantize) quantize(cv);
    return cv;
  }
  g.translate(cv.width / 2, cv.height * 0.62);
  const k = px / 1.4;
  g.scale(k, k);
  drawUnit(g, { id: type.length * 7, type, kind: /crew|infantry|security/.test(type) ? "infantry" : "vehicle", radius: /crew|infantry|security/.test(type) ? 0.3 : 0.42, dir: -0.4, moving: false }, 0, 0, faction, 1 / k, 0);
  if (quantize) quantize(cv);
  return cv;
}

export function createSidebar(app, { onBuild, onCancel, onPlace, onExport, onRadar, onSurge, onRepair }) {
  const el = document.createElement("aside");
  el.id = "battle-sidebar";
  el.className = "battle-sidebar";
  el.hidden = true;
  el.innerHTML = `
    <div class="sb-radar"><canvas width="240" height="180"></canvas></div>
    <div class="sb-meters">
      <div class="sb-credits" title="Credits"><span class="sb-cr">0</span></div>
      <div class="sb-power" title="Power: supply / demand"><div class="sb-bar"><i></i></div><span class="sb-pw"></span></div>
      <div class="sb-compute" title="Compute (PF)">▣ <span class="sb-pf">0</span> PF</div>
      <div class="sb-vibe" hidden title="Vibe: fills as your army deals damage. At 100, Surge: every unit moves and fires 40% faster for 15 s."><span>VIBE</span><div class="sb-bar"><i></i></div><button class="sb-surge" disabled>Surge</button></div>
      <button class="sb-repair" aria-pressed="false" title="Repair: click your damaged buildings to repair them (paid as it goes); click one again to stop. Right-click or Esc to finish."><span class="sb-wrench" aria-hidden="true"></span> Repair</button>
      <button class="sb-export" aria-pressed="false" title="Export raw ore: haul crawlers are paid 1x at once instead of feeding the processors (3x, or 10x with a Battery Fab, over time)">Export raw ore: OFF</button>
    </div>
    <div class="sb-tabs" role="tablist">${TABS.map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}</div>
    <div class="sb-grid"></div>
    <div class="sb-info" aria-live="polite"></div>`;
  document.body.append(el);
  const radar = el.querySelector(".sb-radar canvas");
  let tab = "buildings";
  let icons = new Map();
  let sig = "";

  el.querySelector(".sb-tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (!t) return;
    tab = t.dataset.tab;
    sig = "";
  });
  el.querySelector(".sb-export").addEventListener("click", () => onExport());
  el.querySelector(".sb-repair").addEventListener("click", () => onRepair?.());
  el.querySelector(".sb-surge").addEventListener("click", () => onSurge?.());
  const grid = el.querySelector(".sb-grid");
  // Left click: build one more (Shift: five more), or place a finished building. Right click: one fewer (Shift: none);
  // the last one cancelled is refunded.
  // On pointerdown, not click: the grid is redrawn as progress ticks, and a redraw between press and release eats a click.
  const press = (c, shift) => {
    const st = c.dataset.status;
    if (st === "ready") onPlace(c.dataset.item);
    else if (st !== "locked" && st !== "done") onBuild(c.dataset.item, shift ? 5 : 1);
  };
  grid.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const c = e.target.closest("[data-item]");
    if (!c) return;
    e.preventDefault();
    press(c, e.shiftKey);
  });
  // Enter or Space on a focused card (a keyboard "click" has detail 0; a mouse one was handled on pointerdown).
  grid.addEventListener("click", (e) => { const c = e.target.closest("[data-item]"); if (c && e.detail === 0) press(c, e.shiftKey); });
  grid.addEventListener("contextmenu", (e) => {
    const c = e.target.closest("[data-item]");
    if (!c) return;
    e.preventDefault();
    if (+c.dataset.queued > 0) onCancel(c.dataset.category, c.dataset.item, e.shiftKey);
  });
  radar.addEventListener("pointerdown", (e) => {
    const r = radar.getBoundingClientRect();
    onRadar((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  });

  function icon(B, o) {
    const key = `${o.item}`;
    if (!icons.has(key)) {
      const q = app.retro?.quantizeCanvas;
      const b = B.sim.tech.buildings[o.item];
      const cv = b ? buildingIcon(o.item, b.size, B.factionOf[B.me], 72, q)
        : o.category === "research" ? researchIcon(o.item) : unitIcon(o.item, B.factionOf[B.me], 72, q);
      icons.set(key, cv.toDataURL());
    }
    return icons.get(key);
  }
  function researchIcon(item) {
    const cv = document.createElement("canvas");
    cv.width = 72;
    cv.height = 54;
    const g = cv.getContext("2d");
    g.fillStyle = "#0a1a30";
    g.fillRect(0, 0, 72, 54);
    g.strokeStyle = "#36e0ff";
    g.lineWidth = 2;
    for (let k = 0; k < 5; k++) {
      g.beginPath();
      g.arc(36, 27, 6 + k * 5, k, k + 2.2 + item.length * 0.1);
      g.stroke();
    }
    g.fillStyle = "#ff5cd0";
    g.fillRect(32, 23, 8, 8);
    return cv;
  }

  function update(B) {
    const P = B.sim.players[B.me];
    el.querySelector(".sb-cr").textContent = Math.floor(P.credits).toLocaleString("en-AU");
    const { supply, demand, ratio } = P.power;
    const bar = el.querySelector(".sb-bar i");
    bar.style.width = `${Math.min(100, demand ? (supply / Math.max(supply, demand)) * 100 : 100)}%`;
    bar.className = ratio >= 1 ? "ok" : ratio >= 0.5 ? "low" : "out";
    el.querySelector(".sb-pw").textContent = `${supply} / ${demand} MW`;
    el.querySelector(".sb-pf").textContent = Math.floor(P.compute);
    const vibe = el.querySelector(".sb-vibe");
    vibe.hidden = P.faction !== "collective";
    vibe.querySelector("i").style.width = `${P.surge > 0 ? 100 : P.vibe}%`;
    vibe.querySelector("i").className = P.surge > 0 ? "surge" : P.vibe >= 100 ? "full" : "";
    const sb = vibe.querySelector(".sb-surge");
    sb.disabled = P.vibe < 100 || P.surge > 0;
    sb.textContent = P.surge > 0 ? "SURGING" : "Surge";
    const ex = el.querySelector(".sb-export");
    ex.setAttribute("aria-pressed", String(!!P.exportRaw));
    ex.textContent = `Export raw ore: ${P.exportRaw ? "ON (1x now)" : "OFF"}`;
    ex.classList.toggle("on", !!P.exportRaw);
    for (const b of el.querySelectorAll("[data-tab]")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
    const opts = B.sim.options(B.me).filter((o) => o.category === tab);
    const nsig = opts.map((o) => `${o.item}:${o.status}:${Math.floor(o.progress * 40)}:${P.credits >= o.cost ? 1 : 0}:${o.queued}`).join("|") + tab;
    if (nsig !== sig) {
      sig = nsig;
      grid.innerHTML = opts.map((o) => {
        const poor = o.status === "available" && o.currency === "credits" && P.credits < o.cost;
        const poorC = o.status === "available" && o.currency === "compute" && P.compute < o.cost;
        const pct = Math.round(o.progress * 100);
        const title = o.status === "locked" ? o.reason : o.status === "ready" ? "Ready: click to place, right-click to cancel"
          : o.queued ? `${o.queued} ordered: click for one more (Shift: 5), right-click for one fewer (Shift: none)`
            : poor ? "Not enough credits yet: click to queue it anyway" : poorC ? "Not enough Compute yet" : `Build ${o.name} (Shift: 5)`;
        return `<button class="sb-cameo ${o.status}${poor || poorC ? " poor" : ""}" data-item="${o.item}" data-category="${o.category}" data-status="${o.status}" data-queued="${o.queued}" title="${title}">
          ${o.queued > 1 || (o.queued && o.status !== "building") ? `<span class="sb-count" title="${o.queued} ordered">${o.queued}</span>` : ""}
          <img src="${icon(B, o)}" alt="">
          ${o.status === "building" ? `<span class="sb-clock" style="--p:${pct}%"></span><span class="sb-pct">${pct}%</span>` : ""}
          ${o.status === "ready" ? '<span class="sb-ready">READY</span>' : ""}
          <span class="sb-name">${o.name}</span><span class="sb-cost">${o.currency === "compute" ? `▣ ${o.cost}` : `$${o.cost}`}</span>
        </button>`;
      }).join("") || '<p class="sb-empty">Nothing here yet.</p>';
    }
  }

  function info(text) { el.querySelector(".sb-info").innerHTML = text; }

  function drawRadar(B) {
    const g = radar.getContext("2d");
    const G = B.sim.grid, W = radar.width, H = radar.height;
    const k = Math.min(W / G.W, H / G.H);
    const ox = (W - G.W * k) / 2, oy = (H - G.H * k) / 2;
    if (!B.radarBase) {
      const img = g.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = Math.floor((x - ox) / k), r = Math.floor((y - oy) / k);
        const i = (y * W + x) * 4;
        const col = c >= 0 && r >= 0 && c < G.W && r < G.H ? ground[G.ground[r * G.W + c]] : [0, 0, 0];
        img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
      }
      B.radarBase = img;
    }
    g.putImageData(B.radarBase, 0, 0);
    const f = B.sim.fog[B.me];
    g.fillStyle = "#000";
    for (let r = 0; r < G.H; r++) for (let c = 0; c < G.W; c++) if (!f.explored[r * G.W + c]) g.fillRect(ox + c * k, oy + r * k, k + 0.5, k + 0.5);
    const ore = B.sim.ore.amount;
    g.fillStyle = "#ffb040";
    for (let i = 0; i < G.size; i++) if (ore[i] > 0 && f.explored[i]) g.fillRect(ox + (i % G.W) * k, oy + Math.floor(i / G.W) * k, k, k);
    for (const e of B.sim.entities) {
      const mine = e.owner === B.me;
      if (!mine && !f.visible[G.cellAt(e.x, e.y)]) continue;
      g.fillStyle = mine ? "#5dff7a" : "#ff4a3a";
      const s = e.kind === "building" ? Math.max(3, e.w * k) : 2.5;
      g.fillRect(ox + (e.x - G.ox) * k - s / 2, oy + (e.y - G.oy) * k - s / 2, s, s);
    }
    const v = app.cam.view();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 1;
    g.strokeRect(ox + (v.x0 - G.ox) * k, oy + (v.y0 - G.oy) * k, (v.x1 - v.x0 - SIDEBAR_W / app.cam.scale) * k, (v.y1 - v.y0) * k);
    return { k, ox, oy };
  }

  return {
    el,
    /** The Repair button shows whether repair mode is on. */
    setRepair(on) { const r = el.querySelector(".sb-repair"); r.classList.toggle("on", !!on); r.setAttribute("aria-pressed", String(!!on)); },
    show(B) { el.hidden = false; icons = new Map(); sig = ""; tab = "buildings"; update(B); },
    hide() { el.hidden = true; },
    update, info, drawRadar,
    /** Tab / Shift+Tab: the next or previous build tab. */
    cycleTab(d = 1) { const k = TABS.findIndex(([id]) => id === tab); tab = TABS[(k + d + TABS.length) % TABS.length][0]; sig = ""; },
    radarToWorld(B, fx, fy) {
      const G = B.sim.grid, W = radar.width, H = radar.height;
      const k = Math.min(W / G.W, H / G.H);
      return [G.ox + (fx * W - (W - G.W * k) / 2) / k, G.oy + (fy * H - (H - G.H * k) / 2) / k];
    },
  };
}
