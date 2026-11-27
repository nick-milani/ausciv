// The battle sidebar (spec "Period look" / M3): bevelled metal on the right; the radar minimap on top, a credits
// counter, the power panel (made vs needed, and a loud warning when short) and Compute, then tabs (Buildings, Defences, Infantry, Vehicles,
// Beasts (the Deep Seam's only), Research) over a grid of build icons: a rendered picture, the name and the price; a clock-wipe shows progress and a
// finished building flashes READY until it is placed. Left click = build / place; right click = cancel and refund.
import { buildingIcon } from "./buildings.js";
import { drawUnit } from "./units.js";
import { unitSprite } from "./sprites.js";
import { BEASTS } from "./vbeasts.js";

export const SIDEBAR_W = 264;
/** Phones, tablets and small windows: the sidebar is a drawer (a Build button opens it over the map), so the battlefield
 *  gets the whole screen and the camera centres on the full width. */
export const COMPACT_Q = "(pointer: coarse), (max-width: 760px), (max-height: 520px)";
export const compactUI = () => { try { return matchMedia(COMPACT_Q).matches; } catch { return false; } };
export const sideW = () => (compactUI() ? 0 : SIDEBAR_W);
const TABS = [["buildings", "Build"], ["defences", "Defend"], ["infantry", "Crew"], ["vehicles", "Vehicles"], ["beasts", "Beasts"], ["research", "Research"]];

const ground = { 0: [22, 70, 110], 1: [50, 170, 180], 2: [240, 232, 210], 3: [200, 182, 150], 4: [176, 92, 46], 5: [146, 118, 62], 6: [216, 182, 130], 7: [130, 72, 40], 8: [70, 40, 26] };

function unitIcon(type, faction, px = 64, quantize = null, def = null) {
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
  // Beasts come in all shapes (a long croc, a tall emu, a koala under a drone): fit each one's own box.
  const bs = BEASTS[type];
  g.translate(cv.width / 2, cv.height * (bs ? 0.9 : 0.62));
  const k = bs ? Math.min((px * 0.82) / bs.L, (cv.height * 0.8) / bs.H) / ((def?.radius || 0.3) * 2.6 / bs.L > 1 ? (def.radius * 2.6) / bs.L : 1) : px / 1.4;
  g.scale(k, k);
  const kind = def?.kind || (/crew|infantry|security/.test(type) ? "infantry" : "vehicle");
  drawUnit(g, { id: type.length * 7, type, kind, radius: def?.radius || (kind === "infantry" ? 0.3 : 0.42), dir: -0.4, moving: false }, 0, 0, faction, 1 / k, 0);
  if (quantize) quantize(cv);
  return cv;
}

export function createSidebar(app, { onBuild, onCancel, onPlace, onRadar, onSurge, onRepair }) {
  const el = document.createElement("aside");
  el.id = "battle-sidebar";
  el.className = "battle-sidebar";
  el.hidden = true;
  el.innerHTML = `
    <div class="sb-radar"><canvas width="240" height="180"></canvas></div>
    <div class="sb-meters">
      <div class="sb-credits" title="Credits"><span class="sb-cr">0</span></div>
      <div class="sb-power" title="Power: what your plants make against what your buildings need. Short of power, everything builds slower and defences switch off.">
        <div class="sb-pw-head"><span>Power</span><b class="sb-pw-state">OK</b></div>
        <div class="sb-pw-bar"><i class="use"></i><i class="short"></i></div>
        <div class="sb-pw-nums"><span>Made <b class="sb-pw-made">0</b> MW</span><span>Needed <b class="sb-pw-need">0</b> MW</span></div>
        <p class="sb-pw-warn" hidden></p>
      </div>
      <div class="sb-compute" title="Compute (PF)">▣ <span class="sb-pf">0</span> PF</div>
      <div class="sb-vibe" hidden title="Vibe: fills as your army deals damage. At 100, Surge: every unit moves and fires 40% faster for 15 s."><span>VIBE</span><div class="sb-bar"><i></i></div><button class="sb-surge" disabled>Surge</button></div>
      <div class="sb-reinf" hidden><span>Reinforcements</span><b>0:00</b></div>
      <button class="sb-repair" aria-pressed="false" title="Repair: click your damaged buildings to repair them; a spanner flashes on each until it is whole. Paid as it heals, at most half the building's price: cheaper than rebuilding. Click one again to stop; right-click or Esc to finish."><span class="sb-wrench" aria-hidden="true"></span> Repair</button>
    </div>
    <div class="sb-tabs" role="tablist">${TABS.map(([id, label]) => `<button role="tab" data-tab="${id}">${label}</button>`).join("")}</div>
    <div class="sb-grid"></div>
    <div class="sb-info" aria-live="polite"></div>`;
  document.body.append(el);
  // The drawer's handle (compact screens only, style.css): Build and the credits; it flashes when something is ready.
  const toggle = document.createElement("button");
  toggle.className = "sb-toggle";
  toggle.hidden = true;
  toggle.setAttribute("aria-controls", "battle-sidebar");
  toggle.innerHTML = `<span class="sb-t-label">Build</span><b class="sb-t-cr">0</b>`;
  toggle.addEventListener("click", () => setOpen(!document.body.classList.contains("sb-open")));
  document.body.append(toggle);
  function setOpen(on) { document.body.classList.toggle("sb-open", on); toggle.setAttribute("aria-expanded", String(on)); }
  const radar = el.querySelector(".sb-radar canvas");
  let tab = "buildings";
  const icons = new Map(); // "faction|item" → data URL, kept across battles (each is ~10 ms to draw)
  let sig = "";

  el.querySelector(".sb-tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (!t) return;
    tab = t.dataset.tab;
    sig = "";
  });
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
  // Touch: a tap builds (or places, or says why it is locked); press and hold cancels one, as a right-click does. The
  // item is remembered by name, so a redraw between finger down and up does not lose the tap.
  let touchPress = null;
  grid.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const c = e.target.closest("[data-item]");
    if (!c) return;
    e.preventDefault();
    if (e.pointerType === "touch") {
      const t = { id: e.pointerId, item: c.dataset.item, cat: c.dataset.category, fired: false };
      t.timer = setTimeout(() => {
        const now = grid.querySelector(`[data-item="${t.item}"]`);
        if (now && +now.dataset.queued > 0) { t.fired = true; onCancel(t.cat, t.item, false); navigator.vibrate?.(15); }
      }, 550);
      touchPress = t;
      return;
    }
    press(c, e.shiftKey);
  });
  const touchUp = (e) => {
    const t = touchPress;
    if (!t || t.id !== e.pointerId) return;
    touchPress = null;
    clearTimeout(t.timer);
    if (t.fired || e.type === "pointercancel") return;
    const c = grid.querySelector(`[data-item="${t.item}"]`);
    if (!c) return;
    if (c.dataset.status === "locked") { flashTip(t.item); return; } // no hover on a phone: a tap says what it needs
    press(c, false);
  };
  window.addEventListener("pointerup", touchUp);
  window.addEventListener("pointercancel", touchUp);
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
    const key = `${B.factionOf[B.me]}|${o.item}`;
    if (!icons.has(key)) {
      const q = null; // the 90s palette never runs in a battle, and quantizing reads back every pixel
      const b = B.sim.tech.buildings[o.item];
      const cv = b ? buildingIcon(o.item, b.size, B.factionOf[B.me], 72, q)
        : o.category === "research" ? researchIcon(o.item) : unitIcon(o.item, B.factionOf[B.me], 72, q, B.sim.types[o.item]);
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

  /** The name of a power plant this player can build (Solar Farm, Gas Plant...), or a generic one. */
  function powerPlant(B) {
    const bs = B.sim.tech.buildings, f = B.sim.players[B.me].faction;
    const ok = (d) => d.role === "power" && (!d.faction || [].concat(d.faction).includes(f));
    return Object.values(bs).filter(ok).sort((a, b) => (a.cost || 0) - (b.cost || 0))[0]?.name || "power plant";
  }

  function update(B) {
    const P = B.sim.players[B.me];
    // A battle without a base to run (the prologue): no money, power or build tabs; the next reinforcements instead.
    const noBuild = B.scenario?.build === false;
    el.classList.toggle("no-build", noBuild);
    document.body.classList.toggle("battle-no-build", noBuild && !el.hidden); // the top bar's money and power go too
    const rin = B.mission?.reinforcementsIn, rEl = el.querySelector(".sb-reinf");
    rEl.hidden = !noBuild || rin == null;
    if (!rEl.hidden) rEl.querySelector("b").textContent = `${Math.floor(rin / 60)}:${String(Math.ceil(rin) % 60).padStart(2, "0")}`;
    el.querySelector(".sb-cr").textContent = Math.floor(P.credits).toLocaleString("en-AU");
    // Power: the bar is scaled to the larger of made and needed; green is what is used, red is what is missing.
    const { supply, demand, ratio, factor } = P.power;
    const pw = el.querySelector(".sb-power"), scale = Math.max(supply, demand, 1);
    const short = Math.max(0, demand - supply), state = ratio >= 1 ? (supply - demand < 20 && demand > 0 ? "tight" : "ok") : ratio >= 0.5 ? "low" : "out";
    pw.querySelector(".use").style.width = `${(Math.min(supply, demand) / scale) * 100}%`;
    pw.querySelector(".short").style.width = `${(short / scale) * 100}%`;
    pw.querySelector(".sb-pw-made").textContent = supply;
    pw.querySelector(".sb-pw-need").textContent = demand;
    pw.querySelector(".sb-pw-state").textContent = { ok: `${supply - demand} MW spare`, tight: `${supply - demand} MW spare`, low: "LOW POWER", out: "NO POWER" }[state];
    pw.className = `sb-power ${state}`;
    const warn = pw.querySelector(".sb-pw-warn");
    warn.hidden = !short;
    if (short) warn.textContent = `Short ${short} MW: building at ${Math.round(factor * 100)}% speed, defences off. Build a ${powerPlant(B)}.`;
    el.querySelector(".sb-pf").textContent = Math.floor(P.compute);
    const vibe = el.querySelector(".sb-vibe");
    vibe.hidden = P.faction !== "collective";
    vibe.querySelector("i").style.width = `${P.surge > 0 ? 100 : P.vibe}%`;
    vibe.querySelector("i").className = P.surge > 0 ? "surge" : P.vibe >= 100 ? "full" : "";
    const sb = vibe.querySelector(".sb-surge");
    sb.disabled = P.vibe < 100 || P.surge > 0;
    sb.textContent = P.surge > 0 ? "SURGING" : "Surge";
    const all = B.sim.options(B.me);
    // A tab with something built and waiting to be placed flashes (the selected one too), so it is never forgotten.
    const waiting = new Set(all.filter((o) => o.status === "ready").map((o) => o.category));
    toggle.classList.toggle("has-ready", waiting.size > 0);
    toggle.querySelector(".sb-t-cr").textContent = `$${Math.floor(B.sim.players[B.me].credits).toLocaleString("en-AU")}`;
    const has = new Set(all.map((o) => o.category));
    for (const b of el.querySelectorAll("[data-tab]")) {
      b.hidden = b.dataset.tab === "beasts" && !has.has("beasts"); // only a side that breeds them sees the tab
      b.setAttribute("aria-selected", String(b.dataset.tab === tab));
      b.classList.toggle("has-ready", waiting.has(b.dataset.tab));
    }
    const opts = all.filter((o) => o.category === tab);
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
        return `<button class="sb-cameo ${o.status}${poor || poorC ? " poor" : ""}" data-item="${o.item}" data-category="${o.category}" data-status="${o.status}" data-queued="${o.queued}" data-tip="${title}" data-name="${o.name}" data-cost="${o.currency === "compute" ? `▣ ${o.cost}` : `$${o.cost}`}" aria-label="${o.name}: ${title}">
          ${o.queued > 1 || (o.queued && o.status !== "building") ? `<span class="sb-count" title="${o.queued} ordered">${o.queued}</span>` : ""}
          <img src="${icon(B, o)}" alt="">
          ${o.status === "building" ? `<span class="sb-clock" style="--p:${pct}%"></span><span class="sb-pct">${pct}%</span>` : ""}
          ${o.status === "ready" ? '<span class="sb-ready">READY</span>' : ""}
          <span class="sb-name">${o.name}</span><span class="sb-cost">${o.currency === "compute" ? `▣ ${o.cost}` : `$${o.cost}`}</span>
        </button>`;
      }).join("") || '<p class="sb-empty">Nothing here yet.</p>';
      if (hovered) showTip();
    }
  }

  // The build tooltip: shows at once on hover (the browser's own title tooltip is slow and easy to miss), to the left of
  // the sidebar beside the icon: name and cost, then what it needs (locked) or what a click does. It follows the icon
  // through the grid's redraws (progress ticks), since it reads the hovered item afresh each update.
  const tip = document.createElement("div");
  tip.className = "sb-tip";
  tip.hidden = true;
  document.body.append(tip);
  let hovered = null;
  const showTip = () => {
    const c = hovered && grid.querySelector(`[data-item="${hovered}"]`);
    if (!c || el.hidden) { tip.hidden = true; return; }
    const locked = c.dataset.status === "locked";
    tip.innerHTML = `<b>${c.dataset.name}</b> <span class="sb-tip-cost">${c.dataset.cost}</span><p class="${locked ? "sb-tip-lock" : ""}">${locked ? "🔒 " : ""}${c.dataset.tip}</p>`;
    tip.hidden = false;
    const r = c.getBoundingClientRect(), h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, r.left - tip.offsetWidth - 10)}px`;
    tip.style.top = `${Math.min(window.innerHeight - h - 8, Math.max(8, r.top + r.height / 2 - h / 2))}px`;
  };
  grid.addEventListener("pointerover", (e) => { const c = e.target.closest("[data-item]"); if (c) { hovered = c.dataset.item; showTip(); } });
  grid.addEventListener("pointerleave", (e) => { if (e.pointerType === "touch") return; hovered = null; tip.hidden = true; });
  let tipTimer = 0;
  /** The tooltip for a moment (a tap on a phone, where nothing hovers). */
  function flashTip(item) {
    hovered = item; showTip();
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { if (hovered === item) { hovered = null; tip.hidden = true; } }, 3200);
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
    // The mission's markers: blinking gold rings, so the radar shows where to go.
    if (B.mission?.markers && Math.floor(performance.now() / 450) % 2 === 0) {
      g.strokeStyle = "#ffc24a"; g.lineWidth = 2;
      for (const m of B.mission.markers) { g.beginPath(); g.arc(ox + (m.x - G.ox) * k, oy + (m.y - G.oy) * k, Math.max(4, m.r * k), 0, Math.PI * 2); g.stroke(); }
    }
    const v = app.cam.view();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 1;
    g.strokeRect(ox + (v.x0 - G.ox) * k, oy + (v.y0 - G.oy) * k, (v.x1 - v.x0 - sideW() / app.cam.scale) * k, (v.y1 - v.y0) * k);
    return { k, ox, oy };
  }

  return {
    el,
    /** The Repair button shows whether repair mode is on. */
    setRepair(on) { const r = el.querySelector(".sb-repair"); r.classList.toggle("on", !!on); r.setAttribute("aria-pressed", String(!!on)); },
    show(B) { el.hidden = false; toggle.hidden = false; sig = ""; tab = "buildings"; update(B); },
    /** Close the drawer (placing a building: the map needs the room). */
    close() { setOpen(false); },
    hide() { el.hidden = true; toggle.hidden = true; setOpen(false); document.body.classList.remove("battle-no-build"); },
    update, info, drawRadar,
    /** Tab / Shift+Tab: the next or previous build tab. */
    cycleTab(d = 1) {
      if (el.classList.contains("no-build")) return;
      const shown = TABS.filter(([id]) => !el.querySelector(`[data-tab="${id}"]`)?.hidden);
      const k = shown.findIndex(([id]) => id === tab);
      tab = shown[(k + d + shown.length) % shown.length][0]; sig = "";
    },
    radarToWorld(B, fx, fy) {
      const G = B.sim.grid, W = radar.width, H = radar.height;
      const k = Math.min(W / G.W, H / G.H);
      return [G.ox + (fx * W - (W - G.W * k) / 2) / k, G.oy + (fy * H - (H - G.H * k) / 2) / k];
    },
  };
}
