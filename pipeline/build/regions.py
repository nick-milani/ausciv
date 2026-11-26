"""The campaign's mission regions on the strategic map (regions.json).

Each region is a lon/lat box from the spec's mission table; the builder turns it into the land hexes it covers and
a map-km bounding box, so the campaign screen can light a region and a mission can cut its tactical map from it.
The boxes are game design, not data: they frame each mission's terrain.
"""

from __future__ import annotations

from ..core.geo import MapProjection
from ..core.hexgrid import HexGrid
from ..core.store import load_interim, write_web

REQUIRES = ["_world"]
PRODUCES = ["regions.json"]

LAND = 0

# id, mission, name, (lon_w, lat_n, lon_e, lat_s), tier introduced (spec "Missions")
REGIONS = [
    ("pilbara", 1, "Pilbara", (115.0, -20.0, 121.5, -24.0), "Extract, Refine"),
    ("wa-coast", 2, "WA coast (Kwinana to Geraldton)", (114.0, -27.8, 117.5, -32.6), "Manufacture"),
    ("portland", 3, "Portland, Victoria: the capes and the smelter", (141.0, -37.85, 142.1, -38.6), "Compute"),
    ("snowy", 4, "Snowy Mountains to the east coast", (147.6, -35.0, 150.4, -37.6), "Models, Robots"),
    ("continent", 5, "The whole continent", None, "Carbonite Mythic"),
]


def build() -> None:
    w = load_interim("_world")
    g = w["grid"]
    grid = HexGrid(g["radius"], g["cols"], g["rows"])
    p = w["projection"]
    proj = MapProjection(p["min_x"], p["max_y"], p["margin"], p.get("albers"))
    owner, water = w["owner"], w["water"]
    home = [i for i in range(grid.size) if owner[i] >= 0 and water[i] == LAND]

    out = []
    for rid, mission, name, box, tier in REGIONS:
        if box is None:
            cells = home
            lonlat = None
        else:
            lon_w, lat_n, lon_e, lat_s = box
            cells = []
            for i in home:
                lon, lat = proj.inverse(*grid.center(*grid.col_row(i)))
                if lon_w <= lon <= lon_e and lat_s <= lat <= lat_n:
                    cells.append(i)
            lonlat = {"west": lon_w, "north": lat_n, "east": lon_e, "south": lat_s}
        xs = [grid.center(*grid.col_row(i))[0] for i in cells]
        ys = [grid.center(*grid.col_row(i))[1] for i in cells]
        r = grid.radius
        out.append({
            "id": rid,
            "mission": mission,
            "name": name,
            "tier": tier,
            "lonlat": lonlat,
            "bbox": [round(min(xs) - r, 1), round(min(ys) - r, 1), round(max(xs) + r, 1), round(max(ys) + r, 1)],
            "cells": cells,
        })
        print(f"    {rid}: {len(cells)} land hexes")
    write_web("regions.json", {"version": 1, "regions": out})
