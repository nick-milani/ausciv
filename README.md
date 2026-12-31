# AUSCIV

A browser-based real-time strategy game set on a holographic map of Australia in 2045. You build the AI economy
from dirt to data centres, then build a Mega AI that wipes out everyone, you included. It is a satirical,
playable companion to Nick Milani's Substack post
[PM guide to infinite money glitch ecosystem](https://nickjmilani.substack.com/p/pm-guide-to-infinite-money-glitch-ecosystem),
and to an upcoming post on Australia making finished goods across the AI economy instead of exporting raw materials.

> Map engine forked from [usaciv](https://karpathy.ai/usaciv) by Andrej Karpathy, MIT licence.

**[Play it in your browser](https://nick-milani.github.io/ausciv/)**

![The AUSCIV map: a holographic hex map of Australia built from real elevation data](docs/images/ausciv-map.png)

**What is in here:** a deterministic real-time strategy simulation (fixed 20 ticks a second, seeded random numbers,
a command queue, so a scripted input replays to the same result), an enemy AI, pathfinding, an economy and tech
tree held in data files, and a Python pipeline that turns public elevation data into the map. Plain ES modules and
Canvas 2D: no framework and no build step. 115 simulation tests and 70 pipeline tests run on every push.

**Status: M5 (Mission 1 and the ending).** Open the page: it looks like plain usaciv with Australia, until it
doesn't, and dives into the prologue's battle, already playing itself: click the commander's war rig (the green marker) to take command and finish off the Iron Compact. Then the
vault opens (a 90s FMV cutscene), the title card, the campaign map of Australia, the Mission 1 briefing hologram, and
Mission 1 in the Pilbara: rebuild, refine, and destroy the Deep Seam's export terminal before its Core comes online.
Win it and your own Core comes online, and turns on everyone. In battle, **Attack** (T) sends the selection or the whole army on assault: it picks its own
targets, the deadliest first, then takes the base apart in a sensible order. Esc opens the menu at any time (replay cutscenes, read
the essay, explore the map). Progress is saved in the browser. `#cutscene=twist|briefing|ending` and `#campaign=1`
jump straight there; any other hash skips the cold open.

**M1 (the Australia map):** a painted, holographic hex map of Australia from real elevation
data: red dunes, spinifex, gibber, salt lakes, the Nullarbor, wheatbelts, gum forests, savanna and the Alps, with the
five mission regions in `web/data/regions.json`.

**M2 (the RTS core):** open `#battle=m2-test` for the Pilbara test battle on a 1 km battle map
built from full-resolution ETOPO1: drag-select units, right-click to move them (they path around water and rock),
right-drag to scroll, `Ctrl`+`1`–`9` for control groups, `E` / `R` / `G` for Army, Defend base and Stop. The
simulation is deterministic (`web/js/game/`), tested headless in Node.

**M3 (economy and base building):** `#battle=m3-test`. Deploy the mobile camp into a Site Office,
build from the sidebar (Solar Farm, Ore Processor, Workers' Camp, Machine Shop, R&D Lab, Battery Fab, Data Centre,
turrets), place with the ghost, and watch the haul crawler harvest. Ore exported raw pays 1x at once; refined it pays
3x over time; with a Battery Fab, 10x. Low power slows everything and switches turrets off. Data centres make Compute
for research. Balance lives in `web/data/techtree.json`.

**M4 (combat and the enemy AI):** `#battle=m4-test`: hold the Pilbara against the Iron Compact, whose
AI (`web/js/game/ai.js`) builds a base, harvests, and sends three escalating waves; destroy its base to win. Units
auto-target, chase and return fire; counters come from `units.json` (infantry beats lobbyists, war rigs beat infantry,
turrets beat vehicles, drones beat turrets). Lobbyists capture buildings; the Compact sells buildings for full
kickbacks; the Collective's Vibe meter fills in combat and triggers a Surge. Tracers, explosions, wrecks, burning
buildings, screen shake and "Base under attack" callouts. `#battle=ai-vs-ai` lets the AI play both sides. See [docs/DEV_PLAN.md](docs/DEV_PLAN.md) for the milestones and
[docs/SPEC.md](docs/SPEC.md) for the game. Both are local copies; the online docs are the source of truth.

## Run it

You need [uv](https://docs.astral.sh/uv/) (it fetches Python 3.11+ for you) and, for the JavaScript tests,
Node 20 or later. Nothing else needs installing.

```bash
uv run python -m pipeline serve        # http://127.0.0.1:8765
```

It is a static site: plain ES modules and Canvas 2D, with no framework, no npm and no build step. `web/` can be
uploaded to any static host.

## Test it

```bash
uv run python -m unittest discover -s tests   # pipeline tests
node --test "web/test/**/*.test.mjs"          # simulation and browser-module tests (headless, no DOM)
uv run python -m pipeline check               # validate web/data
```

A headless-browser check loads the page and fails on console errors. It uses playwright-core with your installed
Google Chrome, set up once in `tools/` for local checks and never shipped:

```bash
(cd tools && npm install)
node tools/check-page.mjs
```

## How it is built

- `pipeline/`: a standard-library Python pipeline. Two sources, ETOPO1 relief and Natural Earth (outline, states,
  lakes, rivers, places), are put onto a 25 km hex grid in an Australian Albers projection. Land cover comes from
  published rules over a stylised rainfall model (`pipeline/build/world.py`), not from a survey: the terrain is real,
  the cover is a readable sketch of it. Rebuild everything with `uv run python -m pipeline all` (about 15 MB of
  downloads, cached in `data/raw/`).
- `web/js/`: the app shell (`main.js`), camera, hex grid, the cached map renderer and its tile art (`render/`), the
  top bar and panels (`ui/`), and a small extension API (`app/api.js`). The game is added as an extension in
  `web/js/ext/`, using `registerStaticLayer` for terrain and `registerOverlay` for units.
- `web/dev/art.html`: the art gallery, every terrain and map piece at four zoom levels. `node tools/screenshots.mjs`
  saves the map at four zoom levels and the gallery to `out/shots/` and fails on a blank render or a page error.
- `web/js/render/art/outback.js`: the Australian stamps (gum trees, spinifex, termite mounds, dunes, gibber, salt pans,
  the Nullarbor); `web/js/ext/hologram/`: the cyan command layer (press `H`); `web/js/ext/retro/`: the mid-90s
  digitised look, a 256-colour ramp palette (press `P`).
- `web/dev/trailer.html`: usaciv's in-browser trailer maker. Its storyboard still uses the removed US data, so it
  does not run until M6 re-scripts it for AUSCIV.

`docs/DATA_CONTRACTS.md` describes the data files (v3).

## Credits and licence

The code is MIT-licensed (see [LICENSE](LICENSE)); usaciv's copyright notice is kept alongside ours. AUSCIV is
satire: every character and faction is a fictional archetype. The look is inspired by classic real-time strategy
games, but all the art is original: the maps, terrain, glyphs and icons are drawn in code, and the battle buildings
and units are sprites generated for this game with [PixelLab](https://www.pixellab.ai/) (`web/assets/sprites/`). The
cutscene stills and talking heads (`web/assets/cutscenes/`, `web/assets/heads/`), the unit voice lines
(`web/assets/voices/`) and the music (`web/assets/music/`) were generated for this game with Google's Gemini image,
text-to-speech and Lyria music models; the scripts that made them are `tools/stills.mjs`, `tools/voices.mjs` and
`tools/music.mjs`. This project is not affiliated with or endorsed by any game publisher.

Relief: ETOPO1, NOAA National Centers for Environmental Information. Coastlines, lakes and rivers: Natural Earth
(public domain).
