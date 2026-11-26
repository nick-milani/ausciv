import { esc } from "../format.js";

// The command readout in the top bar: the game's four meters (spec "UI": credits, power, Compute and the Core
// countdown). They read OFFLINE until the economy arrives (M3, M5); setHud() fills them.
const SLOTS = [
  { key: "credits", label: "Credits", glyph: "◆", color: "#ffc24a", title: "Credits from ore: haul, refine, manufacture." },
  { key: "power", label: "Power", glyph: "ϟ", color: "#7dff9a", title: "Power supply versus demand (MW)." },
  { key: "compute", label: "Compute", glyph: "▣", color: "#36e0ff", title: "Compute from data centres (PF)." },
  { key: "core", label: "Carbonite Mythic Core", glyph: "◉", color: "#ff40c8", title: "The Carbonite Mythic Core countdown. When it reaches zero, the game ends for everyone." },
];

export function renderTopbar(nation) {
  const el = document.getElementById("yields");
  el.innerHTML = SLOTS.map((s) => `
    <div class="hud-slot offline" data-hud="${s.key}" title="${esc(s.title)}">
      <span class="hud-glyph" style="color:${s.color}" aria-hidden="true">${s.glyph}</span>
      <span class="hud-label">${esc(s.label)}</span>
      <span class="hud-value" style="--c:${s.color}">OFFLINE</span>
    </div>`).join("");
  const check = () => el.classList.toggle("clipped", el.scrollWidth > el.clientWidth + 1);
  if (typeof ResizeObserver === "function") new ResizeObserver(check).observe(el);
  check();
  watchBarOverflow(document.getElementById("topbar"));
  document.getElementById("turn").innerHTML = `<b>${esc(nation?.year ?? 2045)}</b> · Strategic map`;
}

/** Set a meter: setHud("credits", "12,400") or setHud("credits", null) to show it offline again. */
export function setHud(key, text, label = null) {
  const slot = document.querySelector(`[data-hud="${key}"]`);
  if (!slot) return;
  // An optional label replaces the slot's own while given (a mission's countdown names itself: "Lease due").
  const lab = slot.querySelector(".hud-label");
  if (lab) { lab.dataset.base ??= lab.textContent; lab.textContent = label || lab.dataset.base; }
  slot.classList.toggle("offline", text == null);
  slot.querySelector(".hud-value").textContent = text == null ? "OFFLINE" : String(text);
}

// Phones scroll the whole bar sideways. Mark which ends have more to show (.more-l / .more-r) so CSS can fade them.
function watchBarOverflow(bar) {
  if (!bar || bar.dataset.overflowWatch) return;
  bar.dataset.overflowWatch = "1";
  let raf = 0;
  const update = () => {
    raf = 0;
    const max = bar.scrollWidth - bar.clientWidth;
    bar.classList.toggle("more-l", max > 1 && bar.scrollLeft > 1);
    bar.classList.toggle("more-r", max > 1 && bar.scrollLeft < max - 1);
  };
  const queue = () => { if (!raf) raf = requestAnimationFrame(update); };
  bar.addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(queue);
    ro.observe(bar);
    for (const child of bar.children) ro.observe(child);
  }
  if (typeof MutationObserver === "function") new MutationObserver(queue).observe(bar, { childList: true, subtree: true });
  queue();
}
