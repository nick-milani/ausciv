"""Battle maps: 1 km cells for each mission window (web/data/tactical/<id>.json).

Elevation is full-resolution ETOPO1 interpolated to 1 km, with rugged detail noise added in proportion to the local
relief, so ranges read as broken rock and the plains stay flat. Land and sea come from the Natural Earth state
outlines. Ground types follow published rules (GROUND below): sea depth, the shore, tidal flats, slope classes, and
dry creek beds where water would collect (D8 flow accumulation over the elevation). Each ground type has a movement
cost; 0 = blocked. The map is real terrain at 1 km; the detail inside a cell is drawn by the renderer.
"""

from __future__ import annotations

import math

from ..core.geo import MapProjection, Shape, ShapeIndex
from ..core.missions import BATTLE_MAPS
from ..core.store import load_interim, write_web
from .world import hash01

REQUIRES = ["_world", "natural_earth", "etopo_tactical"]
PRODUCES = ["tactical/pilbara.json"]

CELL_KM = 1.0
# id, key, name, movement cost (× time to cross; 0 = blocked), rule
GROUND = [
    (0, "deep", "Deep water", 0, "Sea deeper than 8 m."),
    (1, "shallows", "Shallows", 0, "Sea 0–8 m deep: impassable to land units, but drawn lighter."),
    (2, "shore", "Beach", 1.2, "Land next to the sea and under 6 m."),
    (3, "flat", "Tidal flat", 2.5, "Land under 5 m within 8 km of the sea: soft mud and salt crust."),
    (4, "plain", "Red plain", 1.0, "Open ground with a slope under 25 m per km."),
    (5, "scrub", "Spinifex", 1.3, "Plain where the ground-cover noise is dense (about a third of it)."),
    (6, "creek", "Creek bed", 1.6, "Where more than 30 km² drains through the cell (D8 flow over the elevation): dry sandy creeks."),
    (7, "rough", "Broken ground", 2.2, "Slope 25–70 m per km: stony rises and range foothills."),
    (8, "rock", "Rock", 0, "Slope ≥ 70 m per km, or a crag where the outcrop noise is high on broken ground: impassable."),
]
# The same rules and ids in a temperate coast theatre (Portland), under local names.
THEATRE_NAMES = {
    "coast": {3: "Swamp", 4: "Pasture", 5: "Coastal heath", 6: "Creek", 7: "Rocky rise", 8: "Basalt cliff"},
    "forest": {3: "Paddock", 4: "Forest floor", 5: "Jarrah forest", 6: "Creek", 7: "Granite rise", 8: "Granite tor"},
    "tropics": {3: "Mangrove flat", 4: "Laterite plain", 5: "Tropical woodland", 6: "Creek", 7: "Rocky rise", 8: "Sandstone"},
}
ROUGH_SLOPE, ROCK_SLOPE = 25.0, 70.0
# Steep country would be mostly impassable rock at these thresholds; these maps read slopes gentler (by this factor)
# so the ranges stay crossable through their valleys and saddles. Maps already in missions are left alone.
SLOPE_SOFTEN = {"snowy": 3.0, "snowy_south": 3.0, "gold_coast": 1.7, "latrobe": 1.6, "tasmania_nw": 1.6}
CREEK_AREA = 30  # cells (km²) draining through a cell
FLAT_DIST_KM, FLAT_ELEV = 8, 5


def value_noise(x: float, y: float, salt: int) -> float:
    """Smooth 2D value noise in [0, 1) from the shared per-cell hash (bilinear between integer lattice points)."""
    x0, y0 = math.floor(x), math.floor(y)
    fx, fy = x - x0, y - y0
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)

    def h(i, j):
        return hash01(((i * 73856093) ^ (j * 19349663)) & 0x7FFFFFFF, salt)

    a, b, c, d = h(x0, y0), h(x0 + 1, y0), h(x0, y0 + 1), h(x0 + 1, y0 + 1)
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy


def fbm(x: float, y: float, salt: int, octaves: int = 4) -> float:
    """Fractal noise in about [-1, 1]."""
    v, amp, f, tot = 0.0, 1.0, 1.0, 0.0
    for k in range(octaves):
        v += amp * (value_noise(x * f, y * f, salt + k) * 2 - 1)
        tot += amp
        amp *= 0.5
        f *= 2.0
    return v / tot


def bilinear(grid: list, lats: list, lons: list, lat: float, lon: float) -> float:
    """Elevation at (lat, lon) from a regular lat/lon grid (rows by ascending lat). Missing samples count as sea."""
    dlat, dlon = lats[1] - lats[0], lons[1] - lons[0]
    fi = (lat - lats[0]) / dlat
    fj = (lon - lons[0]) / dlon
    i0 = max(0, min(len(lats) - 2, int(math.floor(fi))))
    j0 = max(0, min(len(lons) - 2, int(math.floor(fj))))
    ti, tj = fi - i0, fj - j0

    def g(i, j):
        v = grid[i][j]
        return -20.0 if v is None else float(v)

    top = g(i0, j0) * (1 - tj) + g(i0, j0 + 1) * tj
    bot = g(i0 + 1, j0) * (1 - tj) + g(i0 + 1, j0 + 1) * tj
    return top * (1 - ti) + bot * ti


def classify_ground(*, water: bool, elev: float, near_sea: bool, sea_km: float, slope: float, scrub: float,
                    crag: float, drain: int) -> int:
    """Ground id for a cell (rules in GROUND, tried in order)."""
    if water:
        return 0 if elev < -8 else 1
    if near_sea and elev < 6:
        return 2
    if elev < FLAT_ELEV and sea_km <= FLAT_DIST_KM:
        return 3
    if slope >= ROCK_SLOPE or (slope >= ROUGH_SLOPE and crag > 0.42):
        return 8
    if drain > CREEK_AREA and slope < ROCK_SLOPE:
        return 6
    if slope >= ROUGH_SLOPE:
        return 7
    return 5 if scrub > 0.12 else 4


def flow_accumulation(W: int, H: int, elev: list, land: list) -> list:
    """D8 flow accumulation (cells draining through each cell, itself included) over land cells."""
    order = sorted((i for i in range(W * H) if land[i]), key=lambda i: -elev[i])
    acc = [1 if land[i] else 0 for i in range(W * H)]
    for i in order:
        x, y = i % W, i // W
        best, drop = -1, 0.0
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H:
                j = ny * W + nx
                d = (elev[i] - elev[j]) / (1.4142 if dx and dy else 1.0)
                if d > drop:
                    best, drop = j, d
        if best >= 0 and land[best]:
            acc[best] += acc[i]
    return acc


def build_map(map_id: str, proj: MapProjection, land_idx: ShapeIndex, etopo: dict) -> dict:
    name, theatre, centre, (W, H) = BATTLE_MAPS[map_id]
    cx, cy = proj(*centre)
    x0, y0 = math.floor(cx - W / 2), math.floor(cy - H / 2)
    lats, lons, grid = etopo["lat"], etopo["lon"], etopo["alt"]

    base = [0.0] * (W * H)
    water = [False] * (W * H)
    for j in range(H):
        for i in range(W):
            x, y = x0 + i + 0.5, y0 + j + 0.5
            lon, lat = proj.inverse(x, y)
            k = j * W + i
            base[k] = bilinear(grid, lats, lons, lat, lon)
            water[k] = land_idx.locate(x, y) < 0
    # Local relief (max − min over a 5 km neighbourhood) scales the detail noise: ranges get rugged, plains stay flat.
    elev = [0.0] * (W * H)
    for j in range(H):
        for i in range(W):
            k = j * W + i
            if water[k]:
                elev[k] = min(base[k], -1.0)
                continue
            nb = [base[jj * W + ii] for jj in range(max(0, j - 2), min(H, j + 3)) for ii in range(max(0, i - 2), min(W, i + 3))]
            relief = max(nb) - min(nb)
            e = base[k] + fbm((x0 + i) / 3.0, (y0 + j) / 3.0, 401) * (2 + 0.45 * relief)
            elev[k] = max(e, 1.0)

    # Distance to the sea (km, BFS over land) and next-to-sea flags.
    INF = 10 ** 9
    sea_km = [0 if water[k] else INF for k in range(W * H)]
    frontier = [k for k in range(W * H) if water[k]]
    while frontier:
        nxt = []
        for k in frontier:
            x, y = k % W, k // W
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < W and 0 <= ny < H:
                    m = ny * W + nx
                    if sea_km[m] > sea_km[k] + 1:
                        sea_km[m] = sea_km[k] + 1
                        nxt.append(m)
        frontier = nxt

    land = [not w for w in water]
    acc = flow_accumulation(W, H, elev, land)
    ground = [0] * (W * H)
    for j in range(H):
        for i in range(W):
            k = j * W + i
            if not water[k]:
                ex = (elev[j * W + min(W - 1, i + 1)] - elev[j * W + max(0, i - 1)]) / (min(W - 1, i + 1) - max(0, i - 1))
                ey = (elev[min(H - 1, j + 1) * W + i] - elev[max(0, j - 1) * W + i]) / (min(H - 1, j + 1) - max(0, j - 1))
                slope = math.hypot(ex, ey) / CELL_KM / SLOPE_SOFTEN.get(map_id, 1.0)
            else:
                slope = 0.0
            ground[k] = classify_ground(
                water=water[k], elev=elev[k], near_sea=sea_km[k] == 1, sea_km=sea_km[k], slope=slope,
                scrub=fbm((x0 + i) / 6.0, (y0 + j) / 6.0, 409, 3), crag=value_noise((x0 + i) / 1.7, (y0 + j) / 1.7, 419),
                drain=acc[k],
            )
    return {
        "version": 1,
        "id": map_id,
        "name": name,
        "theatre": theatre,
        "cell_km": CELL_KM,
        "origin": [x0, y0],
        "width": W,
        "height": H,
        "elev": [round(e) for e in elev],
        "ground": ground,
        "tables": {"ground": [{"id": g, "key": k, "name": THEATRE_NAMES.get(theatre, {}).get(g, n), "cost": c, "rule": r}
                              for g, k, n, c, r in GROUND]},
    }


def build() -> None:
    w = load_interim("_world")
    ne = load_interim("natural_earth")
    et = load_interim("etopo_tactical")
    p = w["projection"]
    proj = MapProjection(p["min_x"], p["max_y"], p["margin"], p.get("albers"))
    land_idx = ShapeIndex([Shape([[proj(lon, lat) for lon, lat in r] for r in s["rings"]]) for s in ne["states"]], cell_km=50)
    for map_id in BATTLE_MAPS:
        m = build_map(map_id, proj, land_idx, et["maps"][map_id])
        counts = {}
        for g in m["ground"]:
            counts[g] = counts.get(g, 0) + 1
        names = {g: k for g, k, *_ in GROUND}
        print(f"    {map_id}: {m['width']}×{m['height']} km at {m['origin']}; " +
              ", ".join(f"{names[g]} {n}" for g, n in sorted(counts.items(), key=lambda t: -t[1])))
        write_web(f"tactical/{map_id}.json", m)


def check(web_dir):
    """Battle map files: shape, cell counts, ground ids and costs, enough open ground to play on."""
    import json

    out = []
    for map_id in BATTLE_MAPS:
        p = web_dir / "tactical" / f"{map_id}.json"
        if not p.exists():
            out.append(("NOTE", f"tactical/{map_id}.json: missing"))
            continue
        try:
            m = json.loads(p.read_text())
        except ValueError as exc:
            out.append(("FAIL", f"tactical/{map_id}.json: invalid JSON ({exc})"))
            continue
        keys = ["version", "id", "theatre", "cell_km", "origin", "width", "height", "elev", "ground", "tables"]
        missing = [k for k in keys if k not in m]
        if missing:
            out.append(("FAIL", f"tactical/{map_id}.json: missing {', '.join(missing)}"))
            continue
        n = m["width"] * m["height"]
        ids = {g["id"]: g for g in m["tables"]["ground"]}
        if len(m["elev"]) != n or len(m["ground"]) != n:
            out.append(("FAIL", f"tactical/{map_id}.json: elev/ground should have {n} cells"))
            continue
        unknown = sorted({g for g in m["ground"] if g not in ids})
        if unknown:
            out.append(("FAIL", f"tactical/{map_id}.json: unknown ground ids {unknown}"))
            continue
        open_share = sum(1 for g in m["ground"] if ids[g]["cost"] > 0) / n
        level = "PASS" if open_share >= 0.5 else "WARN"
        out.append((level, f"tactical/{map_id}.json: {m['width']}×{m['height']} km, {open_share:.0%} passable"))
    return out
