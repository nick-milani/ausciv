"""Cities, the nation and the states and territories, for the strategic map (world.json v3 companions).

AUSCIV has no economic data: cities are landmarks on the map (Natural Earth populated places with their population
estimate), the nation file names the country and the year, and the states file names each state and territory
with its land-hex count and largest city. Game numbers (credits, power, Compute) come from the game, not from here.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web

REQUIRES = ["natural_earth", "_world"]
PRODUCES = ["cities.json", "nation.json", "states.json"]

GAME_YEAR = 2045
NATIONAL_CAPITAL = "Canberra"
LAND = 0


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def nearest_land(grid: HexGrid, water: list, owner: list, i: int) -> int:
    """i if it is home land, else the nearest home-land hex (breadth-first), so a coastal city sits on land."""
    if i >= 0 and water[i] == LAND and owner[i] >= 0:
        return i
    seen, ring = {i}, [i]
    for _ in range(4):
        nxt = []
        for k in ring:
            for j in grid.neighbours(k):
                if j in seen:
                    continue
                if water[j] == LAND and owner[j] >= 0:
                    return j
                seen.add(j)
                nxt.append(j)
        ring = nxt
    return -1


def build() -> None:
    ne = load_interim("natural_earth")
    w = load_interim("_world")
    g = w["grid"]
    grid = HexGrid(g["radius"], g["cols"], g["rows"])
    p = w["projection"]
    proj = MapProjection(p["min_x"], p["max_y"], p["margin"], p.get("albers"))
    owner, water, abbrs = w["owner"], w["water"], w["states"]

    cities = []
    for pl in ne["places"]:
        x, y = proj(pl["lon"], pl["lat"])
        cell = nearest_land(grid, water, owner, grid.cell_at(x, y))
        if cell < 0:
            print(f"    skipped {pl['name']}: no land hex nearby")
            continue
        st = abbrs[owner[cell]]
        cities.append({
            "id": slug(pl["name"]),
            "name": pl["name"],
            "full": f"{pl['name']}, {st}",
            "states": [st],
            "capital": pl["name"] == NATIONAL_CAPITAL,
            "state_capital": (pl.get("capital") or "").startswith("Admin-1"),
            "x": round(x, 1),
            "y": round(y, 1),
            "cell": cell,
            "population": int(pl["pop"]) if pl.get("pop") else None,
        })
    cities = [c for c in cities if c["population"]]
    cities.sort(key=lambda c: (-c["population"], c["id"]))
    dup = [k for k, n in Counter(c["id"] for c in cities).items() if n > 1]
    if dup:
        raise ValueError(f"duplicate city ids: {dup}")
    write_web("cities.json", cities)

    hexes = Counter(o for o, wt in zip(owner, water) if o >= 0 and wt == LAND)
    states = []
    for k, abbr in enumerate(abbrs):
        mine = [c for c in cities if c["states"] == [abbr]]
        states.append({
            "abbr": abbr,
            "hexes": hexes.get(k, 0),
            "largest_city": mine[0]["id"] if mine else None,
            "capital": next((c["id"] for c in mine if c["state_capital"] or c["capital"]), None),
        })
    write_web("states.json", states)

    write_web("nation.json", {
        "name": "Australia",
        "year": GAME_YEAR,
        "vintage": "Natural Earth 1:50m populated places (population estimates)",
        "nation": {"population": sum(c["population"] for c in cities)},
        "yields": [],
    })
    print(f"    {len(cities)} cities, {len(states)} states and territories")
