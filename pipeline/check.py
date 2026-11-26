"""Validate web/data/*.json against docs/DATA_CONTRACTS.md (v3, Australia) and report data quality.

    uv run python -m pipeline check

Part 1 checks each file's shape: required keys, types, per-cell array lengths and value ranges, and cross
references (cities on home land in their own state, states in world order, region cells on home land).
Part 2 is a data-quality report: land with no cover, covers that never appear, cities sharing a cell, rivers
outside the map.

Every line is PASS, WARN or FAIL (NOTE for information). The exit code is 1 if anything FAILed.

Part 3 runs builder-level checks: any module in pipeline/build/ may define

    def check(web_dir: Path) -> list[tuple[str, str]]   # [(level, message)], level in PASS/NOTE/WARN/FAIL

to validate the files it PRODUCES, so a new builder never has to edit this file. It is discovered automatically
(see run_builder_checks); a missing output should be reported as a NOTE (or WARN), not a FAIL, unless the file is
required. A check that raises is reported as a FAIL with the error.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter
from pathlib import Path

from .core.paths import INTERIM, WEB_DATA

VERSION = 3
REQUIRED = ["world.json", "cities.json", "states.json", "nation.json"]
OPTIONAL = ["regions.json"]

WATER_IDS = range(0, 4)
RELIEF_IDS = range(0, 4)
# Fixed by docs/DATA_CONTRACTS.md (world.json v3): index = cover id.
COVER_KEYS = [
    "none", "rainforest", "eucalypt", "savanna", "spinifex", "red_dunes", "gibber", "salt_lake", "nullarbor",
    "cropland", "grazing", "urban", "alpine", "wetland",
]
COLOR = re.compile(r"^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?([0-9a-fA-F]{2})?$")
ALBERS_KEYS = ["lat1", "lat2", "lat0", "lon0"]


class Report:
    """Collects PASS/WARN/FAIL/NOTE lines and prints them as they come."""

    def __init__(self, quiet: bool = False):
        self.lines: list[tuple[str, str]] = []
        self.quiet = quiet

    def _add(self, level: str, msg: str) -> None:
        self.lines.append((level, msg))
        if not self.quiet:
            print(f"  {level:4}  {msg}")

    def ok(self, msg):
        self._add("PASS", msg)

    def warn(self, msg):
        self._add("WARN", msg)

    def fail(self, msg):
        self._add("FAIL", msg)

    def note(self, msg):
        self._add("NOTE", msg)

    def section(self, title):
        if not self.quiet:
            print(f"\n[{title}]")

    def count(self, level: str) -> int:
        return sum(1 for lv, _ in self.lines if lv == level)

    @property
    def failed(self) -> bool:
        return self.count("FAIL") > 0


def is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _sample(items, n=5) -> str:
    items = list(items)
    more = f" … (+{len(items) - n})" if len(items) > n else ""
    return ", ".join(str(x) for x in items[:n]) + more


def need_keys(r: Report, what: str, obj, keys) -> bool:
    """FAIL (once per object kind) if `obj` is not a dict or lacks keys. Returns True if all present."""
    if not isinstance(obj, dict):
        r.fail(f"{what}: expected an object, got {type(obj).__name__}")
        return False
    missing = [k for k in keys if k not in obj]
    if missing:
        r.fail(f"{what}: missing {', '.join(missing)}")
        return False
    return True


def check_cells(r: Report, name: str, arr, n: int, lo=None, hi=None, *, kind="int") -> bool:
    """A per-cell array: length n, every value an int (or number) within [lo, hi]."""
    if not isinstance(arr, list) or len(arr) != n:
        got = len(arr) if isinstance(arr, list) else type(arr).__name__
        r.fail(f"{name}: expected {n} values, got {got}")
        return False
    test = is_int if kind == "int" else is_num
    bad = [i for i, v in enumerate(arr) if not test(v) or (lo is not None and v < lo) or (hi is not None and v > hi)]
    if bad:
        r.fail(f"{name}: {len(bad)} values not {kind} in [{lo}, {hi}] (cells {_sample(bad)}; e.g. {arr[bad[0]]!r})")
        return False
    return True


# ---------------------------------------------------------------- validators


def check_world(r: Report, w) -> dict | None:
    """Validate world.json. Returns a small context (n, owner, water, states, …) for the other checks, or None."""
    if not isinstance(w, dict):
        r.fail("world.json: not an object")
        return None
    fails_before = r.count("FAIL")
    if w.get("version") != VERSION:
        r.fail(f"world.json: version is {w.get('version')!r}, expected {VERSION}")
    if not need_keys(r, "world.json grid", w.get("grid"), ["radius", "cols", "rows"]):
        return None
    g = w["grid"]
    if not (is_num(g["radius"]) and g["radius"] > 0 and is_int(g["cols"]) and is_int(g["rows"]) and g["cols"] > 0 and g["rows"] > 0):
        r.fail(f"world.json grid: bad values {g}")
        return None
    n = g["cols"] * g["rows"]
    need_keys(r, "world.json", w, ["width", "height", "margin", "projection", "owner", "elev", "elev_max", "water",
                                   "relief", "cover", "tables", "states", "rivers"])
    for k in ("width", "height", "margin"):
        if k in w and not is_num(w[k]):
            r.fail(f"world.json {k}: not a number ({w[k]!r})")
    proj = w.get("projection")
    if "projection" in w and need_keys(r, "world.json projection", proj, ["min_x", "max_y", "margin", "albers"]):
        if not need_keys(r, "world.json projection.albers", proj["albers"], ALBERS_KEYS) or not all(
                is_num(proj["albers"][k]) for k in ALBERS_KEYS):
            r.fail("world.json projection.albers: lat1, lat2, lat0, lon0 must be numbers")

    states = w.get("states") or []
    if not all(isinstance(s, dict) and {"code", "abbr", "name"} <= s.keys() for s in states):
        r.fail("world.json states: every entry needs code, abbr, name")
    abbrs = [s.get("abbr") for s in states if isinstance(s, dict)]
    if len(set(abbrs)) != len(abbrs):
        r.fail(f"world.json states: duplicate abbreviations {sorted(k for k, c in Counter(abbrs).items() if c > 1)}")

    ok = True
    owner = w.get("owner")
    ok &= check_cells(r, "world.json owner", owner, n, -2, len(states) - 1)
    ok &= check_cells(r, "world.json elev", w.get("elev"), n)
    ok &= check_cells(r, "world.json elev_max", w.get("elev_max"), n, 0, 9000)
    water = w.get("water")
    ok &= check_cells(r, "world.json water", water, n, 0, 3)
    ok &= check_cells(r, "world.json relief", w.get("relief"), n, 0, 3)
    ok &= check_cells(r, "world.json cover", w.get("cover"), n, 0, len(COVER_KEYS) - 1)
    owner_ok = isinstance(owner, list) and len(owner) == n and all(is_int(v) and -2 <= v < len(states) for v in owner)
    water_ok = isinstance(water, list) and len(water) == n and all(is_int(v) for v in water)

    if owner_ok and water_ok:
        wet_land = sum(1 for o, wt in zip(owner, water) if o != -1 and wt != 0)
        dry_water = sum(1 for o, wt in zip(owner, water) if o == -1 and wt == 0)
        if wet_land or dry_water:
            r.warn(f"world.json: owner/water disagree on {wet_land} land cells with water>0 and {dry_water} water cells with water=0")
        if isinstance(w.get("relief"), list) and len(w["relief"]) == n:
            bad = sum(1 for wt, rl in zip(water, w["relief"]) if wt != 0 and rl != 0)
            if bad:
                r.fail(f"world.json relief: {bad} water cells have relief != 0")
        cover = w.get("cover")
        if isinstance(cover, list) and len(cover) == n:
            stray = sum(1 for o, wt, c in zip(owner, water, cover) if (o < 0 or wt != 0) and c != 0)
            if stray:
                r.fail(f"world.json cover: {stray} water or foreign cells have cover != 0")
        elev = w.get("elev")
        if isinstance(elev, list) and len(elev) == n:
            high = [i for i, (wt, e) in enumerate(zip(water, elev)) if wt != 0 and is_num(e) and e > 0]
            if high:
                r.fail(f"world.json elev: {len(high)} water cells have elev > 0 (water elev is mean depth, <= 0; cells {_sample(high)})")

    tables = w.get("tables")
    if "tables" in w and need_keys(r, "world.json tables", tables, ["water", "relief", "cover"]):
        for t, ids in (("water", WATER_IDS), ("relief", RELIEF_IDS)):
            got = sorted(e.get("id") for e in tables[t] if isinstance(e, dict))
            if got != list(ids) or not all("name" in e for e in tables[t]):
                r.fail(f"world.json tables.{t}: expected ids {list(ids)} with names, got {got}")
        bad = [e for e in tables["cover"] if not isinstance(e, dict) or not is_int(e.get("id")) or not 0 <= e["id"] < len(COVER_KEYS)
               or e.get("key") != COVER_KEYS[e["id"]] or "name" not in e or (e["id"] and not COLOR.match(str(e.get("color", ""))))]
        got = sorted(e.get("id") for e in tables["cover"] if isinstance(e, dict))
        if bad or got != list(range(len(COVER_KEYS))):
            r.fail(f"world.json tables.cover: expected ids 0..{len(COVER_KEYS) - 1} with the fixed keys, names and colours; "
                   f"{len(bad)} bad entries {_sample(bad, 2)}")

    rivers = w.get("rivers") or []
    bad = [i for i, rv in enumerate(rivers) if not isinstance(rv, dict) or not {"name", "rank", "pts"} <= rv.keys()
           or not is_int(rv["rank"]) or not isinstance(rv["pts"], list) or len(rv["pts"]) < 4 or len(rv["pts"]) % 2 or not all(is_num(v) for v in rv["pts"])]
    if bad:
        r.fail(f"world.json rivers: {len(bad)} malformed (need name, int rank, pts=[x0,y0,x1,y1,…])")

    if ok and r.count("FAIL") == fails_before:
        r.ok(f"world.json: {g['cols']}×{g['rows']} grid, {len(states)} states and territories, {len(rivers)} rivers")
    return {
        "n": n, "grid": g, "owner": owner if owner_ok else None, "water": water if water_ok else None,
        "cover": w.get("cover") if ok else None, "states": states, "width": w.get("width"), "height": w.get("height"),
        "rivers": rivers,
    }


def _home_land(ctx: dict | None, cell) -> bool:
    return bool(ctx and ctx["owner"] and ctx["water"] and is_int(cell) and 0 <= cell < ctx["n"]
                and ctx["owner"][cell] >= 0 and ctx["water"][cell] == 0)


def check_cities(r: Report, cities, ctx: dict | None) -> list | None:
    if not isinstance(cities, list):
        r.fail("cities.json: expected a list")
        return None
    fails_before = r.count("FAIL")
    keys = ["id", "name", "full", "states", "capital", "state_capital", "x", "y", "cell", "population"]
    rows = [c for c in cities if need_keys(r, "cities.json entry", c, keys)]
    ids = Counter(c["id"] for c in rows)
    if any(n > 1 for n in ids.values()):
        r.fail(f"cities.json: duplicate ids {sorted(k for k, n in ids.items() if n > 1)}")
    abbrs = [s.get("abbr") for s in (ctx["states"] if ctx else [])]
    for c in rows:
        what = f"cities.json {c['id']}"
        if not (is_int(c["population"]) and c["population"] > 0):
            r.fail(f"{what}: population must be a positive int ({c['population']!r})")
        if not (is_num(c["x"]) and is_num(c["y"])):
            r.fail(f"{what}: x, y must be numbers")
        if not isinstance(c["capital"], bool) or not isinstance(c["state_capital"], bool):
            r.fail(f"{what}: capital and state_capital must be booleans")
        if not (isinstance(c["states"], list) and c["states"] and all(s in abbrs for s in c["states"])):
            r.fail(f"{what}: states {c['states']!r} not in world.json states")
        if ctx and not _home_land(ctx, c["cell"]):
            r.fail(f"{what}: cell {c['cell']!r} is not home land")
        elif ctx and abbrs and abbrs[ctx["owner"][c["cell"]]] not in c["states"]:
            r.fail(f"{what}: cell is in {abbrs[ctx['owner'][c['cell']]]}, not {c['states']}")
    pops = [c["population"] for c in rows if is_int(c["population"])]
    if pops != sorted(pops, reverse=True):
        r.fail("cities.json: not sorted by population, largest first")
    if sum(1 for c in rows if c["capital"] is True) != 1:
        r.fail("cities.json: expected exactly one national capital")
    if r.count("FAIL") == fails_before:
        r.ok(f"cities.json: {len(rows)} cities")
    return rows


def check_states(r: Report, states, ctx: dict | None) -> None:
    if not isinstance(states, list):
        r.fail("states.json: expected a list")
        return
    fails_before = r.count("FAIL")
    rows = [s for s in states if need_keys(r, "states.json entry", s, ["abbr", "hexes", "largest_city", "capital"])]
    world = [s.get("abbr") for s in (ctx["states"] if ctx else [])]
    if ctx and [s["abbr"] for s in rows] != world:
        r.fail(f"states.json: abbreviations {[s['abbr'] for s in rows]} not in world.json order {world}")
    if ctx and ctx["owner"] and ctx["water"]:
        counts = Counter(o for o, wt in zip(ctx["owner"], ctx["water"]) if o >= 0 and wt == 0)
        for k, s in enumerate(rows):
            if s["hexes"] != counts.get(k, 0):
                r.fail(f"states.json {s['abbr']}: hexes {s['hexes']} but world.json has {counts.get(k, 0)}")
    if r.count("FAIL") == fails_before:
        r.ok(f"states.json: {len(rows)} states and territories")


def check_nation(r: Report, nat) -> None:
    if not need_keys(r, "nation.json", nat, ["name", "year", "vintage", "nation", "yields"]):
        return
    if not is_int(nat["year"]):
        r.fail(f"nation.json year: not an int ({nat['year']!r})")
    elif not isinstance(nat["yields"], list):
        r.fail("nation.json yields: expected a list (empty for AUSCIV)")
    elif not (isinstance(nat["nation"], dict) and is_int(nat["nation"].get("population"))):
        r.fail("nation.json nation.population: expected an int")
    else:
        r.ok(f"nation.json: {nat['name']}, {nat['year']}")


def check_regions(r: Report, doc, ctx: dict | None) -> None:
    if not need_keys(r, "regions.json", doc, ["version", "regions"]) or not isinstance(doc["regions"], list):
        return
    fails_before = r.count("FAIL")
    rows = [x for x in doc["regions"] if need_keys(r, "regions.json region", x, ["id", "mission", "name", "tier", "bbox", "cells"])]
    if [x["mission"] for x in rows] != list(range(1, len(rows) + 1)):
        r.fail(f"regions.json: missions should run 1..{len(rows)} in order, got {[x['mission'] for x in rows]}")
    for x in rows:
        if not x["cells"]:
            r.fail(f"regions.json {x['id']}: no cells")
        elif ctx and not all(_home_land(ctx, c) for c in x["cells"]):
            r.fail(f"regions.json {x['id']}: cells off home land")
        if not (isinstance(x["bbox"], list) and len(x["bbox"]) == 4 and all(is_num(v) for v in x["bbox"])
                and x["bbox"][0] < x["bbox"][2] and x["bbox"][1] < x["bbox"][3]):
            r.fail(f"regions.json {x['id']}: bbox must be [x0, y0, x1, y1] with x0 < x1, y0 < y1")
    if r.count("FAIL") == fails_before:
        r.ok(f"regions.json: {len(rows)} regions ({', '.join(f'{x['id']} {len(x['cells'])}' for x in rows)})")


# ---------------------------------------------------------------- data quality


def quality_cover(r: Report, ctx: dict) -> None:
    if not (ctx["owner"] and ctx["water"] and ctx["cover"]):
        return
    land = [i for i in range(ctx["n"]) if ctx["owner"][i] >= 0 and ctx["water"][i] == 0]
    bare = [i for i in land if ctx["cover"][i] == 0]
    if bare:
        r.warn(f"cover: {len(bare)} home land hexes have no cover (cells {_sample(bare)})")
    seen = Counter(ctx["cover"][i] for i in land)
    missing = [COVER_KEYS[k] for k in range(1, len(COVER_KEYS)) if not seen.get(k)]
    if missing:
        r.warn(f"cover: never used on the map: {', '.join(missing)}")
    if not bare and not missing:
        r.ok(f"cover: all {len(land)} land hexes covered; every cover type appears")


def quality_cities(r: Report, cities: list) -> None:
    shared = [cell for cell, n in Counter(c["cell"] for c in cities).items() if n > 1]
    if shared:
        r.note(f"cities sharing a hex (the largest is drawn): {len(shared)}")
    else:
        r.ok("cities: one per hex")


def quality_rivers(r: Report, ctx: dict) -> None:
    W, H = ctx["width"], ctx["height"]
    if not (is_num(W) and is_num(H)):
        return
    outside_all, stray = [], 0
    for rv in ctx["rivers"]:
        pts = rv.get("pts") if isinstance(rv, dict) else None
        if not isinstance(pts, list):
            continue
        inside = [0 <= pts[j] <= W and 0 <= pts[j + 1] <= H for j in range(0, len(pts) - 1, 2)]
        if not any(inside):
            outside_all.append(rv.get("name"))
        stray += inside.count(False)
    if outside_all:
        r.warn(f"rivers entirely outside the map: {len(outside_all)} ({_sample(outside_all)})")
    elif stray:
        r.warn(f"rivers: {stray} vertices outside the map (contract says clipped)")
    else:
        r.ok(f"rivers: all {len(ctx['rivers'])} inside the map")


def _load(r: Report, web_dir: Path, name: str, required: bool):
    p = web_dir / name
    if not p.exists():
        (r.fail if required else r.note)(f"{name}: missing" + ("" if required else " (optional, skipped)"))
        return None
    try:
        return json.loads(p.read_text())
    except ValueError as exc:
        r.fail(f"{name}: invalid JSON ({exc})")
        return None


LEVELS = ("PASS", "NOTE", "WARN", "FAIL")


def builder_checks() -> list[tuple[str, object]]:
    """(builder module name, check function) for every pipeline/build module that defines check(web_dir).

    Helpers without build() count too, so a module can check a file another builder writes.
    """
    import importlib
    import pkgutil

    from . import build as build_pkg

    out = []
    for m in sorted(pkgutil.iter_modules(build_pkg.__path__), key=lambda m: m.name):
        mod = importlib.import_module(f"{build_pkg.__name__}.{m.name}")
        fn = getattr(mod, "check", None)
        if callable(fn):
            out.append((m.name, fn))
    return out


def run_builder_checks(r: Report, web_dir: Path, checks=None) -> None:
    """Run each builder's check(web_dir) and add its lines to the report (prefixed with the builder name)."""
    checks = builder_checks() if checks is None else checks
    if not checks:
        return
    r.section("builder checks")
    for name, fn in checks:
        try:
            lines = fn(web_dir) or []
        except Exception as exc:  # a broken check must not hide the rest of the report
            r.fail(f"{name}: check() raised {type(exc).__name__}: {exc}")
            continue
        for item in lines:
            try:
                level, msg = item
            except (TypeError, ValueError):
                r.fail(f"{name}: check() returned {item!r}, expected (level, message)")
                continue
            level = str(level).upper()
            if level not in LEVELS:
                r.fail(f"{name}: unknown level {level!r} for: {msg}")
                continue
            r._add(level, f"{name}: {msg}")


def run(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM, quiet: bool = False, builder_checks_=None) -> Report:
    """Run every check and return the report.

    interim_dir is unused (kept for callers). builder_checks_: None = discover the builder check() functions
    (part 3); a list of (name, fn) to run those instead; [] to skip part 3.
    """
    r = Report(quiet)
    r.section(f"contracts (docs/DATA_CONTRACTS.md v{VERSION})")
    docs = {name: _load(r, web_dir, name, True) for name in REQUIRED}
    docs.update({name: _load(r, web_dir, name, False) for name in OPTIONAL})
    ctx = check_world(r, docs["world.json"]) if docs["world.json"] is not None else None
    if docs["nation.json"] is not None:
        check_nation(r, docs["nation.json"])
    cities = check_cities(r, docs["cities.json"], ctx) if docs["cities.json"] is not None else None
    if docs["states.json"] is not None:
        check_states(r, docs["states.json"], ctx)
    if docs["regions.json"] is not None:
        check_regions(r, docs["regions.json"], ctx)

    r.section("data quality")
    if ctx is None:
        r.note("world.json unusable; skipping the data-quality report")
    else:
        quality_cover(r, ctx)
        if cities:
            quality_cities(r, cities)
        quality_rivers(r, ctx)
    run_builder_checks(r, web_dir, builder_checks_)
    return r


def main(web_dir: Path = WEB_DATA, interim_dir: Path = INTERIM) -> int:
    r = run(web_dir, interim_dir)
    print(f"\ncheck: {r.count('PASS')} pass, {r.count('WARN')} warn, {r.count('FAIL')} fail")
    return 1 if r.failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
