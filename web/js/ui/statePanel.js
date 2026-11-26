import { css } from "../color.js";
import { esc, int, popShort } from "../format.js";
import { isCapital } from "../world.js";
import { facts, shareBars, showPanel } from "./infoPanel.js";

/**
 * State or territory intel: size, its towns and the ground it holds.
 * ctx: {w, states (states.json or null), cities, onClose, onCity(city)}
 */
export function openStatePanel(idx, ctx) {
  const { w } = ctx;
  const geo = w.raw.states[idx] || {};
  const st = ctx.states?.find((s) => s.abbr === geo.abbr) || {};
  const name = geo.name || "State";
  const isTerritory = /Territory/.test(name);

  // Land cover mix of the state's hexes, biggest first (top five).
  const counts = new Map();
  let land = 0;
  for (let i = 0; i < w.grid.size; i++) {
    if (w.raw.owner[i] !== idx || w.water[i]) continue;
    land++;
    counts.set(w.cover[i], (counts.get(w.cover[i]) || 0) + 1);
  }
  const mix = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => {
    const t = w.tables.cover.find((c) => c.id === id) || {};
    return { label: t.name || "—", share: n / Math.max(1, land), color: t.color || "#888" };
  });

  const cities = (ctx.cities || []).filter((c) => (c.states || []).includes(geo.abbr)).slice(0, 8);
  const cityRows = cities.length
    ? `<div class="city-list">${cities.map((c) => `<button class="city-row" data-city="${esc(c.id)}" title="${esc(c.full || c.name)}">
        <span class="cr-name">${isCapital(c) ? "★ " : ""}${esc(c.name)}</span>
        <span class="cr-pop">${popShort(c.population)}</span><span class="cr-go" aria-hidden="true">›</span></button>`).join("")}</div>`
    : '<p class="muted">No mapped towns.</p>';
  const area = land * 1.5 * Math.sqrt(3) * w.grid.R ** 2;

  showPanel({
    kind: "state",
    kindLabel: isTerritory ? "Territory" : "State",
    stripe: css(w.stateColor[idx] || [120, 200, 220]),
    title: name,
    sub: esc(geo.abbr || ""),
    headExtra: facts([
      ["Land", `${int(land)} hexes · ≈${int(Math.round(area / 1000) * 1000)} km²`],
      st.capital && ["Capital", esc((ctx.cities || []).find((c) => c.id === st.capital)?.name || st.capital)],
    ]),
    sections: [
      { title: "Ground", html: shareBars(mix) },
      { title: "Towns", html: cityRows },
    ],
    foot: "Area from the 25 km hex grid; land cover is stylised from published rules.",
    onClose: ctx.onClose,
    wire(panel) {
      panel.querySelectorAll("[data-city]").forEach((b) => {
        b.onclick = () => ctx.onCity?.((ctx.cities || []).find((c) => c.id === b.dataset.city));
      });
    },
  });
}
