import { css } from "../color.js";
import { esc } from "../format.js";
import { isCapital } from "../world.js";
import { facts, popLine, showPanel, hidePanel } from "./infoPanel.js";

/** Name of the table entry with this id (world.json tables), or "". */
const tableName = (list, id) => list?.find((t) => t.id === id)?.name || "";

/** Distance (km) from cell `c` to the nearest sea hex, 0 on the coast. The grid is in km (Albers). */
function toSea(w, c) {
  const { grid } = w, x = grid.cx(c), y = grid.cy(c);
  let best = Infinity;
  for (let i = 0; i < grid.size; i++) {
    if (!w.water[i]) continue;
    const d = Math.hypot(grid.cx(i) - x, grid.cy(i) - y);
    if (d < best) best = d;
  }
  return best;
}

/**
 * City intel: where it is and the ground it stands on, as one tidy fact grid; on the campaign map (ctx.missions) also
 * the mission area it belongs to. Free roam shows no mission talk.
 * ctx: {w, cities, regions (regions.json list or null), missions, onClose, onState(stateIndex), onCity(city)}
 */
export function openCityPanel(city, ctx) {
  const { w } = ctx;
  const cell = city.cell ?? -1;
  const owner = cell >= 0 ? w.raw.owner[cell] : -1;
  const col = css(w.stateColor[owner] || [120, 200, 220]);
  const stateRows = (city.states || []).map((abbr) => ({ abbr, i: w.raw.states.findIndex((s) => s.abbr === abbr) }));
  const states = stateRows
    .map(({ abbr, i }) => (i >= 0 && ctx.onState
      ? `<button class="chip" data-state="${i}" title="Open ${esc(w.raw.states[i].name)}">${esc(abbr)}</button>`
      : `<span class="chip">${esc(abbr)}</span>`))
    .join("");
  const stateName = stateRows.map(({ i }) => w.raw.states[i]?.name).filter(Boolean).join(" / ");
  const t = w.tables;
  const role = isCapital(city) ? "National capital" : city.state_capital ? "State capital" : "Town";
  // Where it sits: coastal or how far inland, and the nearest capital (unless it is one).
  let coast = "", near = "";
  if (cell >= 0) {
    const sea = toSea(w, cell);
    coast = sea <= w.grid.R * 2.2 ? "On the coast" : `${Math.round(sea / 10) * 10} km inland`;
    const caps = (ctx.cities || []).filter((c) => c !== city && (c.capital || c.state_capital) && c.cell != null);
    const d = (c) => Math.hypot(w.grid.cx(c.cell) - w.grid.cx(cell), w.grid.cy(c.cell) - w.grid.cy(cell));
    const nc = caps.sort((a, b) => d(a) - d(b))[0];
    if (nc && !(city.capital || city.state_capital)) near = `<button class="cp-link" data-city="${esc(nc.id)}">${esc(nc.name)}</button> · ${Math.round(d(nc) / 10) * 10} km`;
  }
  const region = ctx.missions && cell >= 0 ? (ctx.regions || []).find((r) => r.id !== "continent" && r.cells.includes(cell)) : null;

  showPanel({
    kind: "city",
    kindLabel: role,
    stripe: col,
    title: city.name,
    titleHtml: `${isCapital(city) ? '<span class="cap" title="National capital">★</span> ' : ""}${esc(city.name)}`,
    sub: states ? `<div class="chips">${states}</div>` : "",
    headExtra: popLine(city),
    sections: [
      {
        title: "Where",
        html: facts([
          stateName && ["State", esc(stateName)],
          coast && ["Coast", esc(coast)],
          near && ["Nearest capital", near],
        ]),
      },
      cell >= 0 && {
        title: "Ground",
        html: facts([
          ["Terrain", esc(tableName(t.cover, w.cover[cell]) || "—")],
          ["Relief", esc(tableName(t.relief, w.relief[cell]) || "—")],
          ["Elevation", `${Math.max(0, Math.round(w.raw.elev[cell]))} m`],
        ]),
      },
      region && {
        title: "Mission area",
        html: `<p><b>Mission ${region.mission}: ${esc(region.name)}</b><br><span class="muted">New tier: ${esc(region.tier)}</span></p>`,
      },
    ],
    onClose: ctx.onClose,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
      panel.querySelectorAll("[data-city]").forEach((b) => (b.onclick = () => ctx.onCity?.((ctx.cities || []).find((c) => c.id === b.dataset.city))));
    },
  });
}

export const closeCityPanel = hidePanel;
