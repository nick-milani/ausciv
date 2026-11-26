// Hologram: the near-future command layer over the painted terrain (spec "Art, UI and audio").
//
//   static layer "holo" (z 86, in the cached map, so it costs nothing per frame):
//     a night tint over everything, then a cyan hex grid (fainter on land, brighter at sea), then a glowing
//     cyan coastline and magenta state borders
//   screen overlay (#holo-fx, CSS only): scan lines, a slow sweep line and a vignette, under the UI
//
// Toggle with H or the "Hologram" switch in the Map layers menu (kept in the URL hash, layers=). Intensity is a
// number 0..1 (window.__app.hologram.set(0.6)); the settings screen (M6) will drive it.
import { strokeSegs } from "../../render/art/water.js";

const CYAN = "54,224,255";
const MAGENTA = "255,64,200";
const NIGHT = "rgba(6,14,38,0.28)";

export function install(app) {
  const st = { on: true, intensity: 1 };
  const fx = document.createElement("div");
  fx.id = "holo-fx";
  fx.setAttribute("aria-hidden", "true");
  fx.innerHTML = '<div class="holo-scan"></div><div class="holo-sweep"></div><div class="holo-vignette"></div>';
  document.getElementById("map").after(fx);

  const sync = () => {
    document.body.classList.toggle("holo-on", st.on);
    fx.style.setProperty("--holo", String(st.on ? st.intensity : 0));
    app.requestDraw();
  };

  // Hex outlines of every cell in view, batched by kind (land / sea) so it is two strokes, not thousands.
  function gridPaths(w, range) {
    const { grid } = w;
    const land = new Path2D(), sea = new Path2D();
    const C = grid.corners;
    for (let r = range.r0; r <= range.r1; r++) {
      for (let c = range.c0; c <= range.c1; c++) {
        const i = r * grid.cols + c;
        const p = w.water[i] ? sea : land;
        const x = grid.cx(i), y = grid.cy(i);
        // Three edges per cell (NE, E, SE … then the neighbours draw theirs): corners 4→5→0→1 cover them once.
        p.moveTo(x + C[4][0], y + C[4][1]);
        p.lineTo(x + C[5][0], y + C[5][1]);
        p.lineTo(x + C[0][0], y + C[0][1]);
        p.lineTo(x + C[1][0], y + C[1][1]);
      }
    }
    return { land, sea };
  }

  app.registerStaticLayer({
    id: "holo",
    z: 86,
    snapshot: true,
    // The hex grid is the strategic map's (a battle's cold-open dive still flies over it).
    visible: () => st.on && st.intensity > 0 && (app.mode !== "battle" || !!app.battle?.cinematic),
    sig: () => `${st.intensity}`,
    draw(ctx, vp, w, o) {
      const k = st.intensity;
      const px = 1 / (o.s); // one css px in km
      // Night tint.
      ctx.save();
      o.screen();
      ctx.globalAlpha = k;
      ctx.fillStyle = NIGHT;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      ctx.restore();
      // Grid: hairlines that stay about one pixel wide; they fade out when hexes get too small to read.
      const fade = Math.max(0, Math.min(1, (o.Rpx - 4) / 10));
      if (fade > 0) {
        const { land, sea } = gridPaths(w, o.range);
        ctx.lineWidth = px * (o.Rpx > 40 ? 1.2 : 1);
        ctx.globalCompositeOperation = "screen";
        ctx.strokeStyle = `rgba(${CYAN},${0.16 * fade * k})`;
        ctx.stroke(land);
        ctx.strokeStyle = `rgba(${CYAN},${0.28 * fade * k})`;
        ctx.stroke(sea);
        ctx.globalCompositeOperation = "source-over";
      }
      // Coast glow and state borders.
      ctx.lineCap = "round";
      strokeSegs(ctx, w.coastLines, `rgba(${CYAN},${0.18 * k})`, px * 6);
      strokeSegs(ctx, w.coastLines, `rgba(${CYAN},${0.75 * k})`, px * 1.4);
      ctx.setLineDash([px * 6, px * 4]);
      strokeSegs(ctx, w.stateLines, `rgba(${MAGENTA},${0.55 * k})`, px * 1.3);
      ctx.setLineDash([]);
    },
  });

  app.ui.addMapToggle({
    id: "hologram", label: "Hologram", icon: "◈", title: "Hologram command layer (H)", default: true,
    get: () => st.on,
    set: (v) => { st.on = !!v; sync(); },
  });

  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (app.mode === "battle") return; // in a battle H is "home" (ext/battle)
    if (e.key === "h" || e.key === "H") app.ui.setMapToggle("hologram", !st.on);
  });

  app.hologram = {
    get on() { return st.on; },
    toggle: () => app.ui.setMapToggle("hologram", !st.on),
    set(intensity) { st.intensity = Math.max(0, Math.min(1, +intensity || 0)); sync(); },
  };
  sync();
}
