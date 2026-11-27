# Data contracts (v3, Australia)

The pipeline (Python) and the browser (web/js) agree on these files in `web/data/`. Change a contract here first, then on
both sides. All coordinates are **map km**: Albers equal-area (Australian parameters: standard parallels 18°S and 36°S,
origin 0°N 132°E, on a sphere of radius 6,371.0088 km), origin top-left, y **down** (see `pipeline/core/geo.py`).
Per-cell arrays have length `grid.cols * grid.rows`, with index `row * cols + col` (pointy-top, odd-r layout, see
`pipeline/core/hexgrid.py` ⇄ `web/js/hex.js`). `null` always means "no data". Never write `0` as a stand-in for "unknown".

v3 replaced usaciv's US v2 contract in M1: counties, land-cover percentages, lenses, resources and the economy are gone;
the cover table is Australian; files carry the projection.

## Pipeline conventions

* **Sources** (`pipeline/sources/*.py`) are discovered automatically: any `Source` subclass with `info = SourceInfo(...)`.
  `process()` returns a dict. It may include `"vintage"` (str) and `"_files"` (raw-file paths relative to
  `data/raw/<id>/` that this processing actually used). AUSCIV has two: `etopo` (ETOPO1 relief, 107°E–159°E, 47°S–7°S)
  and `natural_earth` (1:50m countries, Australian states, lakes, rivers, populated places).
* **Builders** (`pipeline/build/*.py`) are discovered automatically: a module with `REQUIRES`, `PRODUCES` and `build()`.
  They run in dependency order (`world` → `cities`, `regions` → `catalog`). Interims made by builders start with `_`.
* The **`_world` interim** (made by `world`) holds: `grid`, `projection` (`MapProjection` kwargs: `min_x`, `max_y`,
  `margin`, `albers`), `owner`, `states` (abbreviations, world.json order), `water`, `cover`, `relief`, `elev`, `rain`
  (the modelled annual rainfall in mm for home land, 0 elsewhere). A cell is home land when `owner[cell] >= 0` and
  `water[cell] == 0`.
* The per-cell hash `hash01(i, salt)` is the same integer hash in `pipeline/build/world.py` and `web/js/hex.js`
  (tests pin both to the same values), so rules and art agree per cell.
* Python is **standard library only**. Downloads go through `Source.download()`, which caches them and records provenance
  in `data/raw/<id>/manifest.json`. Under `--offline` sources use the newest complete cached data.
* **Builder checks.** Any module in `pipeline/build/` may define `check(web_dir: Path) -> list[(level, message)]`, level one
  of `PASS`, `NOTE`, `WARN`, `FAIL`; `pipeline check` runs them after its own checks. Read only `web_dir`, report a
  missing output as a NOTE, and validate your file's shape against this document.

## world.json

```
{
  "version": 3,
  "grid": {"radius": 25.0, "cols": 103, "rows": 112},
  "width": km, "height": km, "margin": 200,
  "projection": {"min_x": km, "max_y": km, "margin": 200, "albers": {"lat1": -18, "lat2": -36, "lat0": 0, "lon0": 132}},
  "owner":    [int per cell]   state index (into "states") >= 0, -1 water, -2 foreign land (Indonesia, PNG, NZ…)
  "elev":     [int per cell]   mean ETOPO1 metres; water cells hold their mean depth (<= 0)
  "elev_max": [int per cell]   highest land sample (m), 0 for water
  "water":    [int per cell]   0 land, 1 ocean, 2 coast (next to land or shallower than 200 m), 3 lake
  "relief":   [int per cell]   0 flat, 1 hills, 2 mountains, 3 peaks (water is always 0)
  "cover":    [int per cell]   cover id (below); 0 on water and foreign land
  "tables": {"water": [...], "relief": [...], "cover": [...], "notes": {"water", "relief", "cover", "rain"}},
  "states": [{"code": "AU-NSW", "abbr": "NSW", "name": "New South Wales"}, ...],   sorted by name
  "rivers": [{"name", "rank" (int, 1 = biggest), "pts": [x0, y0, x1, y1, ...]}]     clipped to the map
}
```

Each table entry is `{id, name, rule, color?}`; the cover table adds `key`. **Cover ids are fixed** (the browser's art picks
stamps by id; `web/js/terrain.js` holds the same table as a fallback and a test keeps the two equal):

| id | key | name | rule (summary; world.json carries the full text) |
| --- | --- | --- | --- |
| 0 | none | None | water or foreign land |
| 1 | rainforest | Rainforest | wet tropics, western Tasmania |
| 2 | eucalypt | Eucalypt forest | modelled rainfall ≥ 750 mm |
| 3 | savanna | Tropical savanna | north of 20.5°S, rainfall ≥ 500 mm |
| 4 | spinifex | Spinifex | the arid rest: hummock grass on red earth |
| 5 | red_dunes | Sand desert | inside a named sand desert, rainfall < 320 mm |
| 6 | gibber | Gibber plain | stony desert of the Lake Eyre basin |
| 7 | salt_lake | Salt lake | ≥ 3 of 7 samples in a Natural Earth salt lake |
| 8 | nullarbor | Nullarbor plain | flat limestone plain, 30°S–33°S, 124°E–132°E |
| 9 | cropland | Wheatbelt | south of 28°S, rainfall 330–700 mm (three in five hexes) |
| 10 | grazing | Grazing land | rainfall 400–750 mm left over, the rest of the wheatbelt |
| 11 | urban | Urban | a city of 300,000+ in the hex |
| 12 | alpine | Alpine | the Alps and the Tasmanian Central Plateau |
| 13 | wetland | Floodplain | tropical coast under 15 m |

Land cover is **stylised**: rules over a rainfall model and approximate desert extents, not a land-cover survey. Relief
thresholds are scaled to Australia (hills from a 45 m standard deviation inside the hex, mountains from 110 m).

## cities.json

A list, largest population first:

```
{"id": "sydney", "name": "Sydney", "full": "Sydney, NSW", "states": ["NSW"], "capital": false, "state_capital": true,
 "x": km, "y": km, "cell": int (home land, in the city's state), "population": int}
```

Cities are Natural Earth 1:50m populated places (population estimates); a coastal city's `cell` is moved to the nearest
home-land hex. Exactly one city has `capital: true` (Canberra).

## states.json

A list in world.json `states` order: `{"abbr", "hexes" (home land hexes), "largest_city" (id or null), "capital" (id or null)}`.

## nation.json

`{"name": "Australia", "year": 2045, "vintage": str, "nation": {"population": int}, "yields": []}`. `yields` stays empty:
the game's numbers (credits, power, Compute) come from the game, not from data.

## regions.json (optional)

The campaign's mission regions (`pipeline/build/regions.py`; boxes are game design):

```
{"version": 1, "regions": [{"id": "pilbara", "mission": 1, "name": "Pilbara", "tier": "Extract, Refine",
  "lonlat": {"west", "north", "east", "south"} | null, "bbox": [x0, y0, x1, y1] (km), "cells": [home-land cell ids]}]}
```

Missions run 1..5 in order; mission 5 (`continent`) has every home-land cell and `lonlat: null`.

## tactical/<id>.json (battle maps)

One per mission window (`pipeline/core/missions.py`, built by `pipeline/build/tactical.py` from full-resolution ETOPO1):

```
{"version": 1, "id": "pilbara", "name", "theatre": "desert", "cell_km": 1, "origin": [x0, y0] (map km, top-left),
 "width": 128, "height": 96, "elev": [int m per cell], "ground": [ground id per cell],
 "tables": {"ground": [{"id", "key", "name", "cost" (× time to cross; 0 = blocked), "rule"}]}}
```

Cell `(i, j)` covers map km `[x0 + i, x0 + i + 1) × [y0 + j, y0 + j + 1)`, index `j * width + i`, in the same km as
world.json, so the battle map sits exactly on the strategic map. Ground ids (desert theatre): 0 deep water, 1
shallows, 2 beach, 3 tidal flat, 4 red plain, 5 spinifex, 6 creek bed, 7 broken ground, 8 rock (0 and 1 and 8 block).

## units.json

`{"version", "note", "armour": {class: description}, "types": {"<type>": {"name", "faction", "kind":
"infantry"|"vehicle"|"drone", "speed" (km/s of game time on open ground), "sight" (km), "radius" (km), "hp", "armour":
"light"|"heavy"|"drone", "weapon"?: {damage, range (km), rof (shots/s), projectile: "bullet"|"shell"|"rocket"|"missile"|
"flame", vs: {armour class: multiplier}, splash (km)}, "flies"?, "capture"?}}}`. Tune here, not in code.

## techtree.json

`{"version", "note", "economy": {start_credits, ore_value, tiers: {raw, refined, manufactured}, truck_capacity,
harvest_per_second, unload_per_second, refine_per_second, build_radius, low_power_floor}, "buildings": {"<type>":
{name, category: "buildings"|"defences", cost, time (s), power (MW, + supplies / − draws), size: [w, h] cells, hp,
prereq: [building types], produces?: "infantry"|"vehicles", free_unit?, compute? (PF per second), buildable?}},
"units": {"<type>": {category, cost, time, prereq}}, "research": {"<id>": {name, compute (cost), effect: {refine_rate |
truck_speed: multiplier}}}}`. Balance lives here, not in code.

## scenarios/<id>.json

```
{"version": 1, "id", "name", "map" (a tactical map id), "seed", "players": [{"id", "faction", "name", "human"}],
 "camera": {"cell": [col, row], "scale" (css px per km)},
 "units": [{"type", "owner" (player id), "cell": [col, row] (fractions allowed), "count"?, "dir"?}],
 "buildings"?: [{"type", "owner", "cell": [col, row] (top-left)}],
 "deposits"?: [{"kind": "iron"|"lithium"|"copper"|"rare_earth", "cell": [col, row], "radius" (cells), "richness"}]}
Players may carry "credits" (else economy.start_credits).
```

`#battle=<id>` opens a scenario. The simulation (`web/js/game/sim.js`) is deterministic: a scenario, a seed and a list
of commands stamped with their tick always replay to the same state. Commands: move, stop, harvest, deploy, build,
cancel, place, rally, export, attack, attackmove, capture, sell, surge, autopilot, lock, assault (see the header of
`web/js/game/sim.js`).

Campaign scenarios (M5: `prologue`, `mission1`, `ending`) add:

```
players[].ai: {"buildOrder": [role...], "waves": [{"at" (s), "size"}]}   a computer player (web/js/game/ai.js)
players[].autopilot: true   a human side that starts on its AI (the cold open) until {type: "autopilot", on: false}
units[].tag: "commander"    kept on the entity (the cold open's marker)
"reveal": [[col, row, radius], ...]   ground explored at the start for human players
"rules": {"autoResult": false}         the sim never ends the battle on its own (the mission does)
"mission": {"objectives": [{"id", "text", "when" (condition), "after"? (objective id), "optional"?}],
            "countdown"?: {"label", "owner", "seconds", "onExpire": "lose"|"rogue", "expireText"?},
            "winText"?, "loseText"?, "noLose"?}          see web/js/game/mission.js for the conditions
"tutorial": [{"text", "done" (a condition, or {selected: type} | {selectedArmy: n} | {ordered: true} | {after: s})}]
"briefing": {"from", "subject", "portrait": "harrow"|"foreman"|"core", "memo": [paragraph...]}
"music": {"src": "assets/music/<file>.mp3", "start": seconds}   the level's own song, from its top, looping for the
             whole level; cutscene songs play on until the next level starts (ext/campaign/index.js scoreFor)
"cutscenes": {<id>: {"title", "shots": [{"still" (placeholder key, web/js/ext/campaign/stills.js), "image" (a file
             under web/, or null), "dur" (s), "from"/"to": [cx, cy, zoom], "speaker", "line", "prompt" (for the
             real still), "digits"?/"caption"? (the countdown still)}]}}
```

`#cutscene=<id>` plays a cutscene (twist, briefing, ending); `#campaign=1` opens the campaign map. Progress is saved
in localStorage under `ausciv.save.v1` as `{prologueDone, mission1Done, endingSeen, tookCommand, stats}`.

## assets/sprites/manifest.json

```
{"version": 1, "credit", "facings": ["south", "south-east", "east", "north-east", "north", "north-west", "west", "south-west"],
 "buildings": {<type>: "buildings/<type>.png"},
 "units": {<type>: {"dirs": [8 paths, in facings order]} | {"variants": [[8 paths], ...] (skin-tone variants)}}}
```

Generated (PixelLab) battle sprites, loaded by `web/js/ext/battle/sprites.js`; a missing file falls back to the art
drawn in code.

## sources.json

The provenance list written by the `catalog` builder (source info + downloaded files with URL, sha256, size, date).

## Browser module boundaries (web/js)

* `world.js`: `prepareWorld(world, cities, extras) → w` with `w.grid`, `w.raw`, `w.stateColor[]`, `w.cityByCell: Map<cell, city>`;
  `applyLens(w, lens, band = null)` sets `w.colors`/`w.rgb`; exports `WATER = -1`, `FOREIGN = -2`.
* `camera.js`: `Camera` with `fit()`, `toScreen()`, `toWorld()`, `zoomAt()`, `panBy()`, `centerOn()`, `flyTo(x, y, scale, ms)`,
  `step(dt) → bool stillMoving`, `view()`.
* `render/*`: map drawing and banners. `main.js` owns input, state and wiring. `ui/*` owns DOM panels.
* The `state` object (owned by `main.js`, read by `render/*`): `cities`, `lens` (a lenses.json lens or null = terrain),
  `band` (`[t0, t1]` in normalised lens units 0..1, or null: cells outside are dimmed, see `applyLens`), `hoverCell`,
  `selectedCity` (a city object or null), `selectedState` (a state index, abbr, fips or `{index|abbr|fips}`, or null;
  resolved with `world.js` `stateIndex(w, ref)`), `showResources`.
* `render/snapshot.js`: `renderToCanvas(target, cam, w, state, nation, opts) → {cam, hits}` draws a full frame off-screen
  (share images, OG cards) without touching the on-screen cache. `target` is a canvas, OffscreenCanvas or 2D context;
  `opts`: `banners = true`, `overlay = true`, `dpr = 1`, `fit = "contain"|"cover"|"same"`, or an explicit `scale`, `x`, `y`.

## Browser extension API (window.__app; main.js "extension API", app/api.js)

Extensions live in `web/js/ext/<name>/index.js` and export `install(app)`; `ext/index.js` loads `hologram` (the cyan
command layer, `H`). `layers` (usaciv's roads, rail, forts, ports, wonders and trade art) is kept but not installed: its
US data is gone. The game itself arrives as an extension from M2. The API:

**Data.**
* `app.data.<name>`: the core files (`world`, `cities`, `states`, `nation`) are loaded before anything runs (`lenses` is an
  empty list and `resources` null since M0). Optional files: `undefined` until loaded, `null` when missing (404) or invalid.
* `app.loadData(name) → Promise<data | null>`: loads `data/<name>.json` once (cached promise; later calls return the same
  promise) and sets `app.data[name]`. Emits `"data"` `{name, data}` when it arrives. `regions` is requested right after
  the first frame (the panels use it).

**Static map layers** (art that belongs in the cached map, drawn once per cache render):

```js
const off = app.registerStaticLayer({
  id: "roads",                 // unique; registering the same id again replaces the layer
  z: 55,                       // where it draws among the built-in steps (app.layerZ / render/map.js Z)
  draw(ctx, vp, w, o) {},      // required. ctx starts in world km (saved/restored around the call)
  visible() { return on; },    // optional; false = not drawn, not hit-tested (part of the cache key)
  sig() { return "v1"; },      // optional; any string that changes when the art must re-render (cache key)
  minRpx: 6, maxRpx: Infinity, // optional zoom range in hex radius css px (drawn when minRpx <= Rpx < maxRpx)
  hit(xKm, yKm, Rpx) { return item | null; },   // optional hover / click test, pointer in world km
  tooltip(item) { return "<b>html</b>" | {text: "plain"} | null; },  // optional; a string is HTML: escape data yourself
  click(item, ev) { return true; },             // optional; true consumes the click (see below)
  warm(ctx, vp, w, o) {},      // optional; paint sprites for vp's zoom in idle time (stamps may land anywhere)
  snapshot: true,              // default true: drawn into share images too
});
off();   // or app.unregisterStaticLayer("roads" | layer)
```

* `o` = `{Rpx, s, dpr, lod, lens, selectedCity, showResources, snapshot, app, cells, range: {r0, r1, c0, c1},
  world(), screen(), toScreen(x, y) → [css px]}`. `cells` are the visible cell indices; `o.screen()` switches ctx to
  screen css px of the cache canvas (use `o.toScreen`), `o.world()` back. Use sprites (`render/art/sprites.js`
  getSprite/drawSprite) for anything richer than a few paths.
* Built-in z steps: `WATER 10`, `LAND 20` (land tiles), `GRID 30`, `GLYPHS 40` (terrain), `RIVERS_BORDERS 50`, `CITIES 60`
  (city tiles), `FOG 70` (edge mist), `RESOURCES 80` (screen-space icons), `LABELS 90` (state names). A layer with z
  between two steps draws after the lower one; equal to a step = right after it. Suggested slots: 45 terrain
  improvements, **55 roads and rail**, 58 restricted ground / protected land hatching, **65 sites** (ports, airports,
  forts, wonders, plaques), **85 trade routes** (above resources, under state names).
* The cache key includes every layer's id, `visible()` and `sig()`, so toggling or restyling re-renders the cache and
  nothing else does. Errors in `draw`/`hit`/`sig`/... are logged once per layer and the layer is skipped.
* **Performance**: nothing may animate continuously (an idle map draws no frames); keep each layer under ~3 ms per cache
  render at typical zooms (time it with `drawStatic(..., {layers: app.staticLayers(), timings: T})`: it reports
  `layer:<id>`); precompute geometry once (not per draw); cull to `vp`.
* `app.staticLayers()` lists the registered layers; `app.hitLayer(mx, my)` (screen css px) → `{layer: id, item} | null`.

**Hover and click.** The hover tooltip asks the layers (highest z first, only those drawn at the current zoom) after the
city banners: the first non-null `hit()` wins and its `tooltip(item)` is shown (the cell tooltip otherwise). The
`"hover"` event payload is `{cell, city, resource, x, y, layer, item}` (`layer` = id or null). A click builds
`ev = {cell, city, resource, state, x, y, pointerType, layer, item}`; outside a mode the layer's `click(item, ev)` goes
first (true consumes it), then the `"mapclick"` handlers, then the default (select city/state). While a mode is active
(City View, advisors) the `"mapclick"` handlers go first and the layer's `click` only after them.

**Map toggles.** `app.ui.addMapToggle({id, label, icon, get() → bool, set(on), title?, default?}) → remove()`: a switch
in the "Map" menu next to the Resources toggle in the lens dock (one button + a small menu, so it fits phones). `set` is
yours (flip the state your layer's `visible()` reads); main redraws. The hash key `layers` lists the switches that are on
(`#layers=roads,rail,military`, `layers=none`) and is written only while some switch differs from its default; switches
added after load are set from it, and ids whose extension has not loaded yet stay in the URL. `app.ui.mapToggles()` →
`[{id, label, on}]`. `app.ui.setMapToggle(id, on) → bool` switches one from code exactly as the menu would (redraw,
hash), e.g. an advisor's "show roads, rail and forts" button; false if no toggle has that id (yet).

**URL.** Core keys: `lens`, `city` (city id, e.g. `sydney`), `state`, `at`, plus extension keys (`layers`, ...).
* `#state=` accepts an abbreviation (`WA`, `nsw`) or a state name (`western_australia`); a link keeps the form it was
  opened with; the app writes the abbreviation.
* `at=x,y,z`: `x`, `y` = the map-km point at the centre of the screen (rounded), and `z` = **log2(camera scale ÷
  home-fit scale)**, the zoom relative to the "whole country fits" view: `0` = home framing, `1` = twice as close,
  negative = zoomed out past it. It is relative so a link frames the same area on any screen size; it is *not* the
  absolute scale (css px per km) that `app.flyTo(x, y, scale)` and `camera.scale` use. Convert with
  `scale = fitScale × 2^z`. `at` is written only once the user (or an extension) has moved the camera.
* When the hash is written: during a fly-to the link names the **destination** right away (within one 350 ms debounce
  of the flight starting); after a pan or wheel zoom it catches up 350 ms after the camera settles; `app.setMode`
  writes it on the next task. Lens, selection and mode changes push a history entry (Back undoes them); camera moves
  replace the current one. `app.hash.flush()` writes immediately (Share calls it before copying).

**Debug handles** (not data contracts): `app.hologram = {on, toggle(), set(intensity 0..1)}` from `ext/hologram`.
