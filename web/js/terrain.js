// Terrain tables. world.json v2 ships its own `tables` (water / relief / cover); these are the fallbacks used
// when a field is missing, and the v1 `terrain` codes, which are translated into the v2 arrays.
import { parseHex } from "./color.js";

// v1 terrain codes (pipeline/build/world.py before v2). Only used to derive water/relief from old files.
export const V1_TERRAIN = [
  { id: 0, name: "Ocean", water: 1 }, { id: 1, name: "Coast", water: 2 }, { id: 2, name: "Lake", water: 3 },
  { id: 3, name: "Lowlands" }, { id: 4, name: "Plains" }, { id: 5, name: "High plains" }, { id: 6, name: "Plateau" },
  { id: 7, name: "Hills", relief: 1 }, { id: 8, name: "Mountains", relief: 2 }, { id: 9, name: "Alpine", relief: 3 },
];

export const DEFAULT_TABLES = {
  water: [
    { id: 0, name: "Land" },
    { id: 1, name: "Ocean", color: "#1b4266", rule: "Water deeper than ~200 m, away from land." },
    { id: 2, name: "Coast", color: "#2d6d97", rule: "Water next to land or shallower than 200 m." },
    { id: 3, name: "Lake", color: "#3a80b0", rule: "Hex centre inside a Natural Earth lake." },
  ],
  relief: [
    { id: 0, name: "Flat", rule: "Gentle terrain." },
    { id: 1, name: "Hills", rule: "Rough terrain inside the hex." },
    { id: 2, name: "Mountains", rule: "Very rough or high terrain." },
    { id: 3, name: "Peaks", rule: "Alpine heights." },
  ],
  // Australian cover (world.json v3; pipeline/build/world.py COVER). The ids are fixed by the data contract.
  cover: [
    { id: 0, key: "none", name: "Unknown" },
    { id: 1, key: "rainforest", name: "Rainforest", color: "#1f5a34" },
    { id: 2, key: "eucalypt", name: "Eucalypt forest", color: "#46653a" },
    { id: 3, key: "savanna", name: "Tropical savanna", color: "#b39a4a" },
    { id: 4, key: "spinifex", name: "Spinifex", color: "#c48f4e" },
    { id: 5, key: "red_dunes", name: "Sand desert", color: "#c8743c" },
    { id: 6, key: "gibber", name: "Gibber plain", color: "#9a5a3a" },
    { id: 7, key: "salt_lake", name: "Salt lake", color: "#e6ddd0" },
    { id: 8, key: "nullarbor", name: "Nullarbor plain", color: "#b9b08f" },
    { id: 9, key: "cropland", name: "Wheatbelt", color: "#c9b45a" },
    { id: 10, key: "grazing", name: "Grazing land", color: "#a3a35a" },
    { id: 11, key: "urban", name: "Urban", color: "#8a8378" },
    { id: 12, key: "alpine", name: "Alpine", color: "#c9d3cf" },
    { id: 13, key: "wetland", name: "Floodplain", color: "#4f8a6e" },
  ],
};

// Cover ids (fixed by the data contract, world.json v3).
export const COVER = {
  NONE: 0, RAINFOREST: 1, EUCALYPT: 2, SAVANNA: 3, SPINIFEX: 4, DUNES: 5, GIBBER: 6, SALT: 7, NULLARBOR: 8, CROP: 9,
  GRAZING: 10, URBAN: 11, ALPINE: 12, WETLAND: 13,
};

/** Red-earth and dry covers: drawn with desert mountains, sand texture and no forest. */
export const ARID_COVERS = new Set([COVER.SPINIFEX, COVER.DUNES, COVER.GIBBER, COVER.SALT, COVER.NULLARBOR]);

// Merge the file's tables over the defaults (by id), so a missing colour or name never breaks rendering.
export function resolveTables(tables) {
  const out = {};
  for (const key of ["water", "relief", "cover"]) {
    const byId = new Map(DEFAULT_TABLES[key].map((t) => [t.id, { ...t }]));
    for (const t of tables?.[key] || []) byId.set(t.id, { ...(byId.get(t.id) || {}), ...t });
    out[key] = [...byId.values()].sort((a, b) => a.id - b.id);
  }
  return out;
}

// Elevation colour ramp for land without land-cover data (Canada, Mexico, v1 files).
const ELEV_STOPS = [
  [-100, "#5d8a39"], [250, "#7c9744"], [700, "#a39c58"], [1400, "#b09366"], [2200, "#9a8068"], [3000, "#8c8078"],
  [3800, "#d8dde0"],
].map(([e, c]) => [e, parseHex(c)]);

export function elevColor(elev) {
  if (elev <= ELEV_STOPS[0][0]) return ELEV_STOPS[0][1];
  for (let k = 1; k < ELEV_STOPS.length; k++) {
    const [e1, c1] = ELEV_STOPS[k];
    if (elev <= e1) {
      const [e0, c0] = ELEV_STOPS[k - 1];
      const t = (elev - e0) / (e1 - e0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ELEV_STOPS[ELEV_STOPS.length - 1][1];
}

export const OCEAN_DEEP = parseHex("#0d2a47");
export const OCEAN_DEEP_CSS = "#0d2a47";
