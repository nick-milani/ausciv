# AUSCIV: Command & Compute

A browser-based, Command & Conquer–style RTS set on a holographic map of Australia in 2045. You build the AI economy
from dirt to data centres, then build a Mega AI that wipes out everyone, you included. It is a satirical, playable
companion to a BPM Substack post on Australia making finished goods across the AI economy instead of exporting raw
materials.

> Map engine forked from [usaciv](https://karpathy.ai/usaciv) by Andrej Karpathy, MIT licence.

**Status: M0 (fork and setup).** The stripped fork still shows usaciv's US map. M1 replaces it with Australia; the
game itself arrives from M2. See [docs/DEV_PLAN.md](docs/DEV_PLAN.md) for the milestones and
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

- `pipeline/`: a standard-library Python pipeline. Each data source turns a publisher's files into tidy JSON, and
  builders put that data onto a 25 km hex grid in `web/data/`. AUSCIV keeps two global sources, ETOPO1 relief and
  Natural Earth; the 26 US-only sources were removed in M0.
- `web/js/`: the app shell (`main.js`), camera, hex grid, the cached map renderer and its tile art (`render/`), the
  top bar and panels (`ui/`), and a small extension API (`app/api.js`). The game is added as an extension in
  `web/js/ext/`, using `registerStaticLayer` for terrain and `registerOverlay` for units.
- `web/dev/art.html`: the art gallery, every terrain and map piece at four zoom levels.
- `web/dev/trailer.html`: usaciv's in-browser trailer maker. Its storyboard still uses the removed US data, so it
  does not run until M6 re-scripts it for AUSCIV.

`docs/DATA_CONTRACTS.md` describes the data files. Until M1 rewrites it for Australia, parts of it describe US files
that M0 removed.

## Credits and licence

The code is MIT-licensed (see [LICENSE](LICENSE)); usaciv's copyright notice is kept alongside ours. AUSCIV is
satire: every character and faction is a fictional archetype. The look is inspired by classic real-time strategy
games, but every glyph, icon and texture is original and drawn in code. This project is not affiliated with or
endorsed by any game publisher.

Relief: ETOPO1, NOAA National Centers for Environmental Information. Coastlines, lakes and rivers: Natural Earth
(public domain).
