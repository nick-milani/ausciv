import { css } from "../color.js";
import { esc } from "../format.js";
import { isCapital } from "../world.js";
import { facts, popLine, showPanel, hidePanel } from "./infoPanel.js";

/** Name of the table entry with this id (world.json tables), or "". */
const tableName = (list, id) => list?.find((t) => t.id === id)?.name || "";

/**
 * City intel: where it is, the ground it stands on, and the mission area it belongs to.
 * ctx: {w, regions (regions.json list or null), onClose, onState(stateIndex)}
 */
export function openCityPanel(city, ctx) {
  const { w } = ctx;
  const cell = city.cell ?? -1;
  const owner = cell >= 0 ? w.raw.owner[cell] : -1;
  const col = css(w.stateColor[owner] || [120, 200, 220]);
  const states = (city.states || [])
    .map((abbr) => ({ abbr, i: w.raw.states.findIndex((s) => s.abbr === abbr) }))
    .map(({ abbr, i }) => (i >= 0 && ctx.onState
      ? `<button class="chip" data-state="${i}" title="Open ${esc(w.raw.states[i].name)}">${esc(abbr)}</button>`
      : `<span class="chip">${esc(abbr)}</span>`))
    .join("");
  const t = w.tables;
  const region = cell >= 0 ? (ctx.regions || []).find((r) => r.id !== "continent" && r.cells.includes(cell)) : null;
  const role = isCapital(city) ? "National capital" : city.state_capital ? "State capital" : "Town";

  showPanel({
    kind: "city",
    kindLabel: role,
    stripe: col,
    title: city.name,
    titleHtml: `${isCapital(city) ? '<span class="cap" title="National capital">★</span> ' : ""}${esc(city.name)}`,
    sub: `${esc(city.full || "")}${states ? `<div class="chips">${states}</div>` : ""}`,
    headExtra: popLine(city),
    sections: [
      {
        title: "Ground",
        html: cell >= 0 ? facts([
          ["Terrain", esc(tableName(t.cover, w.cover[cell]) || "—")],
          ["Relief", esc(tableName(t.relief, w.relief[cell]) || "—")],
          ["Elevation", `${Math.round(w.raw.elev[cell])} m`],
        ]) : '<p class="muted">Off the map grid.</p>',
      },
      region && {
        title: "Mission area",
        html: `<p><b>Mission ${region.mission}: ${esc(region.name)}</b><br><span class="muted">New tier: ${esc(region.tier)}</span></p>`,
      },
    ],
    foot: "Population: Natural Earth estimate. Terrain: ETOPO1 relief; land cover is stylised from published rules.",
    onClose: ctx.onClose,
    wire(panel) {
      panel.querySelectorAll("[data-state]").forEach((b) => (b.onclick = () => ctx.onState(+b.dataset.state)));
    },
  });
}

export const closeCityPanel = hidePanel;
