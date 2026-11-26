"""The map itself: hex grid, land/water, relief, land cover, states and territories, rivers.

AUSCIV: Australia in an Albers equal-area projection (core/geo.py AUSTRALIA), 25 km hexes. Land and state borders
come from Natural Earth admin-1, relief from ETOPO1, and land cover from published rules (a stylised rainfall model
plus elevation, latitude and distance from each coast), not from a land-cover survey: the map is real terrain, the
cover is a readable sketch of it.

Also saves interim "_world" (grid + projection + per-cell state/water/cover/rain) so the other builders can drop
their data onto the same hexes.
"""

from __future__ import annotations

import math
from collections import Counter, deque

from ..core.geo import MapProjection, Shape, ShapeIndex
from ..core.hexgrid import SQRT3, HexGrid
from ..core.store import load_interim, save_interim, write_web

REQUIRES = ["natural_earth", "etopo"]
PRODUCES = ["_world", "world.json"]

HEX_RADIUS_KM = 25.0
MARGIN_KM = 200.0
HEX_STEP_KM = SQRT3 * HEX_RADIUS_KM  # centre-to-centre distance of neighbouring hexes
DROP_STATES = {"JB"}  # Jervis Bay Territory: smaller than a hex; its land goes to NSW
# Natural Earth postal codes → the usual Australian abbreviations.
ABBR = {"NS": "NSW", "QL": "QLD", "VI": "VIC", "TS": "TAS", "CT": "ACT", "WA": "WA", "NT": "NT", "SA": "SA"}

# Cell owner codes (besides state index >= 0)
WATER, FOREIGN = -1, -2

# --- tables (written to world.json so the frontend reads one definition) ---------------------

LAND, OCEAN, COAST, LAKE = range(4)
TIDAL_SEA_SHARE = 0.5  # share of ETOPO samples below 0 m that keeps a sea-centred hex as water
COAST_DEPTH_M = -200
WATER_TABLE = [
    {"id": LAND, "name": "Land", "rule": "At least 4 of the hex's 7 sample points (centre + 6) fall on Natural Earth state or country outlines, unless the centre is sea and the ETOPO1 mean is at or below sea level, or at least half its ETOPO1 samples are."},
    {"id": OCEAN, "name": "Ocean", "color": "#14324f", "rule": "Sea deeper than 200 m and not next to land."},
    {"id": COAST, "name": "Coast", "color": "#22607f", "rule": "Sea next to a land hex, or shallower than 200 m (ETOPO1 mean)."},
    {"id": LAKE, "name": "Lake", "color": "#2f7896", "rule": "Water hex inside a Natural Earth freshwater lake or reservoir (Lake Argyle). Salt lakes are land cover, not water."},
]
WATER_NOTE = (
    "Natural Earth 1:50m outlines and ETOPO1 don't meet exactly. A sea hex whose ETOPO1 mean is above sea level (and "
    "under half of its samples below it) becomes land when at least 4 of its 6 neighbours are land; it takes the "
    "neighbours' majority owner. A sea hex's elevation is the mean of its ETOPO1 samples below sea level."
)

FLAT, HILLS, MOUNTAINS, PEAKS = range(4)
LAND_MIN_ALT_M = -100  # ETOPO samples below this inside a land hex are treated as sea floor
# Scaled to Australia, the flattest continent, and exaggerated on purpose (spec: "always summer", nice mountains):
# usaciv's US thresholds (85 m / 260 m) left the Pilbara 94% flat.
HILLS_STD_M, MOUNTAINS_STD_M, MOUNTAINS_MEAN_M, PEAKS_MEAN_M, PEAKS_MAX_M = 38, 85, 1000, 1400, 1700
RELIEF_TABLE = [
    {"id": FLAT, "name": "Flat", "rule": f"Elevation standard deviation inside the hex under {HILLS_STD_M} m."},
    {"id": HILLS, "name": "Hills", "rule": f"Elevation standard deviation ≥ {HILLS_STD_M} m."},
    {"id": MOUNTAINS, "name": "Mountains", "rule": f"Elevation standard deviation ≥ {MOUNTAINS_STD_M} m, or mean elevation ≥ {MOUNTAINS_MEAN_M:,} m."},
    {"id": PEAKS, "name": "Peaks", "rule": f"Mean elevation ≥ {PEAKS_MEAN_M:,} m, or a sample ≥ {PEAKS_MAX_M:,} m (the Main Range of the Alps)."},
]
RELIEF_NOTE = (
    "From ETOPO1 samples (~9 km apart, about 20 per hex) with altitude ≥ -100 m, so bays and sea floor don't "
    "count; all samples are used if none qualify. Water hexes are always flat."
)

# --- land cover ---------------------------------------------------------------------------------
# Ids are fixed by docs/DATA_CONTRACTS.md (world.json v3). Order = the order the rules are tried in.
NONE, RAINFOREST, EUCALYPT, SAVANNA, SPINIFEX, DUNES, GIBBER, SALT, NULLARBOR, CROPLAND, GRAZING, URBAN, ALPINE, WETLAND = range(14)
COVER = [
    (URBAN, "urban", "Urban", "#8a8378", "A city of 300,000 people or more (Natural Earth POP_MAX) stands in the hex."),
    (SALT, "salt_lake", "Salt lake", "#e6ddd0", "At least 3 of the hex's 7 sample points fall inside a Natural Earth salt lake (Eyre, Torrens, Gairdner, Frome, Mackay, Barlee, Disappointment)."),
    (ALPINE, "alpine", "Alpine", "#c9d3cf", "Highest ETOPO1 sample ≥ 1,300 m south of 35°S, or ≥ 1,000 m in Tasmania: the Alps and the Central Plateau."),
    (RAINFOREST, "rainforest", "Rainforest", "#1f5a34", "Wet tropics (rainfall ≥ 1,500 mm north of 19.5°S within 120 km of the east coast) or western Tasmania (west of 146.5°E, rainfall ≥ 1,400 mm)."),
    (WETLAND, "wetland", "Floodplain", "#4f8a6e", "Tropical coast (north of 18°S) under 15 m and flat, next to the sea: Kakadu and the Gulf floodplains."),
    (SAVANNA, "savanna", "Tropical savanna", "#b39a4a", "North of 20.5°S with rainfall ≥ 500 mm."),
    (EUCALYPT, "eucalypt", "Eucalypt forest", "#46653a", "Rainfall ≥ 750 mm: the Great Dividing Range and the coast east of it, the south-west corner and Tasmania."),
    (NULLARBOR, "nullarbor", "Nullarbor plain", "#b9b08f", "Flat and under 250 m inside an ellipse over 29.9°S–32.9°S, 124°E–132°E: the treeless limestone plain."),
    (DUNES, "red_dunes", "Sand desert", "#c8743c", "Rainfall under 320 mm, not mountainous, inside an ellipse around a named sand desert: Great Sandy, Gibson, Great Victoria, Tanami, Simpson, Strzelecki."),
    (GIBBER, "gibber", "Gibber plain", "#9a5a3a", "Flat, rainfall under 320 mm and under 300 m inside an ellipse over the Lake Eyre basin (24°S–30.8°S, 133.5°E–143°E): stony desert."),
    (CROPLAND, "cropland", "Wheatbelt", "#c9b45a", "South of 28°S with rainfall 330–700 mm, under 600 m and not mountainous: three in five such hexes are cropped (a fixed per-hex hash), the rest grazing."),
    (GRAZING, "grazing", "Grazing land", "#a3a35a", "Rainfall 400–750 mm that no rule above claimed, or the uncropped part of the wheatbelt: grassy woodland and pasture."),
    (SPINIFEX, "spinifex", "Spinifex", "#c48f4e", "Everything drier: hummock grassland on red earth, the arid interior, the Pilbara and the Barkly."),
]
COVER_NOTE = (
    "Stylised, not surveyed. Rainfall is a model (see RAIN_NOTE), and the deserts and plains are ellipses around their "
    "published extents, with edges jittered per hex so they read as natural. Foreign hexes have cover 0 (none)."
)
RAIN_NOTE = (
    "Annual rainfall model (mm), from each land hex's latitude, longitude, elevation and its distance from four coasts "
    "(north: sea north of 18°S; east: east of 141°E and north of 39°S; south: south of 31°S; west: west of 116°E): "
    "a monsoon term falling from 1,600 mm at 11°S to nothing at 22°S and fading inland, an east-coast term of "
    "1,300 mm fading over ~250 km with a boost on the Great Dividing Range, a winter-rain term south of 30°S of "
    "900 mm (plus 350 mm per degree south of 38°S) fading over ~180 km, and a 180 mm floor. It reproduces the shape of the Bureau of Meteorology's rainfall "
    "map (wet north and east rims, dry centre), not its values."
)

SAND_DESERTS = [  # (name, lat_n, lat_s, lon_w, lon_e): boxes around each desert; the rule uses the ellipse inside
    ("Great Sandy", -18.0, -23.5, 119.5, 128.0),
    ("Tanami", -18.0, -22.5, 128.0, 132.5),
    ("Gibson", -22.5, -26.5, 121.5, 127.5),
    ("Great Victoria", -25.8, -31.0, 122.5, 134.5),
    ("Simpson", -23.6, -27.8, 135.2, 139.0),
    ("Strzelecki", -27.2, -30.3, 139.2, 142.4),
]
GIBBER_BOX = ("Sturt Stony / Tirari", -24.0, -30.8, 133.5, 143.0)
NULLARBOR_BOX = ("Nullarbor", -29.9, -32.9, 124.0, 132.0)
URBAN_MIN_POP = 300_000


def rainfall(lat: float, lon: float, elev: float, d_north: float, d_east: float, d_south: float, d_west: float) -> float:
    """Modelled annual rainfall (mm) for a land hex. d_* are km to the nearest sea of each coast (inf if none)."""
    monsoon = 1600 * max(0.0, min(1.0, (lat + 22) / 11)) * math.exp(-d_north / 600)  # lat is negative: -11 → 1, -22 → 0
    east = 0.0
    if lat > -39:
        orographic = 1.0 + 0.6 * max(0.0, min(1.0, (elev - 300) / 900)) if d_east < 250 else 1.0
        east = 1300 * math.exp(-d_east / 250) * orographic
    south = 0.0
    if lat < -30:
        # Winter rain; the Roaring Forties make it much wetter south of 38°S (western Tasmania: 2,000+ mm).
        amp = 900 + 350 * max(0.0, -38 - lat)
        south = amp * min(1.0, (-30 - lat) / 4) * math.exp(-min(d_south, d_west) / 180)
    return round(180 + monsoon + east + south)


def in_box(lat: float, lon: float, box, h: float = 0.5) -> bool:
    """Inside the ellipse inscribed in the box, with an edge jittered by the per-hex hash h, so deserts and plains
    have ragged natural edges rather than straight ones."""
    _, lat_n, lat_s, lon_w, lon_e = box
    a, b = (lat_n - lat_s) / 2, (lon_e - lon_w) / 2
    r = ((lat - (lat_n + lat_s) / 2) / a) ** 2 + ((lon - (lon_w + lon_e) / 2) / b) ** 2
    return r <= 1.15 + 0.45 * (h - 0.5)


def classify_cover(*, lat: float, lon: float, elev: float, elev_max: float, relief: int, rain: float,
                   d_north: float, d_east: float, salt_share: float, urban: bool, h: float) -> int:
    """Cover id for a land hex, by the rules in COVER (tried in order). h is a fixed per-hex hash in [0, 1)."""
    if urban:
        return URBAN
    if salt_share >= 3 / 7:
        return SALT
    if (lat < -35 and elev_max >= 1300) or (lat < -40.5 and elev_max >= 1000):
        return ALPINE
    if (lat > -19.5 and rain >= 1500 and d_east <= 120) or (lat < -40.5 and lon < 146.5 and rain >= 1400):
        return RAINFOREST
    if lat > -18 and elev < 15 and relief == FLAT and d_north <= HEX_STEP_KM * 1.01:
        return WETLAND
    if lat > -20.5 and rain >= 500:
        return SAVANNA
    if rain >= 750:
        return EUCALYPT
    if relief == FLAT and elev < 250 and in_box(lat, lon, NULLARBOR_BOX, h):
        return NULLARBOR
    if rain < 320 and relief <= HILLS and any(in_box(lat, lon, b, h) for b in SAND_DESERTS):
        return DUNES
    if relief == FLAT and rain < 320 and elev < 300 and in_box(lat, lon, GIBBER_BOX, h):
        return GIBBER
    if lat < -28 and 330 <= rain <= 700 and elev < 600 and relief <= HILLS:
        return CROPLAND if h < 0.6 else GRAZING
    if 400 <= rain <= 750:
        return GRAZING
    return SPINIFEX


def hash01(i: int, salt: int = 0) -> float:
    """Deterministic per-cell number in [0, 1); the same integer hash as web/js/hex.js."""
    h = (i * 374761393 + salt * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967296


def coast_distances(grid: HexGrid, water: list, sea_class: dict) -> dict:
    """km from every land hex to the nearest sea hex of each class (multi-source BFS over land hexes)."""
    out = {}
    for cls in ("north", "east", "south", "west"):
        dist = [math.inf] * grid.size
        q = deque()
        for i, c in sea_class.items():
            if cls in c:
                dist[i] = 0.0
                q.append(i)
        while q:
            i = q.popleft()
            for j in grid.neighbours(i):
                if water[j] == LAND and dist[j] == math.inf:
                    dist[j] = dist[i] + HEX_STEP_KM
                    q.append(j)
        out[cls] = dist
    return out


def classify_relief(mean: float, std: float, peak: float = 0.0) -> int:
    if mean >= PEAKS_MEAN_M or peak >= PEAKS_MAX_M:
        return PEAKS
    if std >= MOUNTAINS_STD_M or mean >= MOUNTAINS_MEAN_M:
        return MOUNTAINS
    if std >= HILLS_STD_M:
        return HILLS
    return FLAT


def is_valley_floor(samples: list) -> bool:
    """True when the lower 60% of a hex's land samples is flat lowland (within 60 m, under 400 m): the hex is mostly
    valley floor even if a range at its edge makes the whole hex's spread look hilly or mountainous."""
    if len(samples) < 6:
        return False
    v = sorted(samples)
    lo = v[: max(3, int(len(v) * 0.6))]
    return lo[-1] < 400 and lo[-1] - lo[0] < 30


def simplify(points: list[tuple[float, float]], min_km: float) -> list[tuple[float, float]]:
    out = [points[0]]
    for p in points[1:-1]:
        if math.dist(p, out[-1]) >= min_km:
            out.append(p)
    out.append(points[-1])
    return out


def clip_segment(p, q, w, h):
    """Liang–Barsky: the part of segment p→q inside [0,w]×[0,h], or None."""
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, w - x0), (-dy, y0), (dy, h - y0)):
        if pk == 0:
            if qk < 0:
                return None
            continue
        t = qk / pk
        if pk < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline(pts, w, h) -> list[list[tuple[float, float]]]:
    """Split a polyline into the pieces that lie inside the map rectangle."""
    pieces, cur = [], []
    for p, q in zip(pts, pts[1:]):
        seg = clip_segment(p, q, w, h)
        if seg is None:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = []
            continue
        a, b = seg
        if cur and math.dist(cur[-1], a) < 1e-9:
            cur.append(b)
        else:
            if len(cur) >= 2:
                pieces.append(cur)
            cur = [a, b]
        if b != q:  # left the map inside this segment
            pieces.append(cur)
            cur = []
    if len(cur) >= 2:
        pieces.append(cur)
    return pieces


def land_runs(pts, is_land, step: float = 2.0) -> list[list[tuple[float, float]]]:
    """Split a projected polyline (densified every `step` km) into the runs whose points satisfy is_land."""
    runs, cur = [], []
    for k, (p, q) in enumerate(zip(pts, pts[1:])):
        n = max(1, math.ceil(math.dist(p, q) / step))
        for j in range(0 if k == 0 else 1, n + 1):
            t = j / n
            pt = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
            if is_land(pt):
                cur.append(pt)
            else:
                if len(cur) >= 2:
                    runs.append(cur)
                cur = []
    if len(cur) >= 2:
        runs.append(cur)
    return runs


def join_lines(lines: list[list[tuple[float, float]]], tol: float = 0.5) -> list[list[tuple[float, float]]]:
    """Greedily join polylines whose ends meet (within `tol` km), reversing pieces as needed."""
    lines = [list(l) for l in lines]
    joined = True
    while joined:
        joined = False
        for a in range(len(lines)):
            for b in range(len(lines)):
                if a == b or not lines[a] or not lines[b]:
                    continue
                la, lb = lines[a], lines[b]
                for la2, lb2 in ((la, lb), (la, lb[::-1]), (la[::-1], lb), (la[::-1], lb[::-1])):
                    if math.dist(la2[-1], lb2[0]) <= tol:
                        lines[a] = la2 + lb2[1:]
                        lines[b] = []
                        joined = True
                        break
        lines = [l for l in lines if l]
    return lines


def hex_lattice(radius: float, step: float) -> list[tuple[float, float]]:
    """Offsets of a square lattice (spacing `step`) that fall inside a pointy-top hex."""
    half_w = SQRT3 / 2 * radius
    n = int(radius // step) + 1
    out = []
    for iy in range(-n, n + 1):
        for ix in range(-n, n + 1):
            x, y = (ix + 0.5) * step, (iy + 0.5) * step
            if abs(x) <= half_w and abs(y) <= radius - abs(x) / SQRT3:
                out.append((x, y))
    return out


def majority(values: list, centre) -> object:
    """Most common value; ties go to `centre` if it is among the tied, else to the first seen."""
    counts = Counter(values)
    top = max(counts.values())
    tied = [v for v in counts if counts[v] == top]
    return centre if centre in tied else tied[0]



def build() -> None:
    ne = load_interim("natural_earth")
    etopo = load_interim("etopo")

    states = [{**s, "abbr": ABBR.get(s["abbr"], s["abbr"])} for s in ne["states"] if s["abbr"] not in DROP_STATES]
    states.sort(key=lambda s: s["name"])
    nsw = next(k for k, s in enumerate(states) if s["abbr"] == "NSW")
    dropped = [s for s in ne["states"] if s["abbr"] in DROP_STATES]

    # Projection: fit the states and territories with a margin.
    probe = MapProjection(0, 0, 0)
    xs, ys = [], []
    for s in states:
        for ring in s["rings"]:
            for lon, lat in ring:
                x, y = probe._albers(lon, lat)
                xs.append(x)
                ys.append(y)
    proj = MapProjection(min(xs), max(ys), MARGIN_KM)
    width = max(xs) - min(xs) + 2 * MARGIN_KM
    height = max(ys) - min(ys) + 2 * MARGIN_KM
    grid = HexGrid.covering(width, height, HEX_RADIUS_KM)
    print(f"    grid {grid.cols}×{grid.rows} = {grid.size} hexes of {HEX_RADIUS_KM:g} km")

    def shape(rings):
        return Shape([[proj(lon, lat) for lon, lat in r] for r in rings])

    state_idx = ShapeIndex([shape(s["rings"]) for s in states])
    dropped_idx = ShapeIndex([shape(s["rings"]) for s in dropped])
    foreign_idx = ShapeIndex([shape(c["rings"]) for c in ne["countries"]], cell_km=200)
    fresh = [l for l in ne["lakes"] if (l.get("featurecla") or "") != "Alkaline Lake"]
    salt = [l for l in ne["lakes"] if (l.get("featurecla") or "") == "Alkaline Lake"]
    lake_idx = ShapeIndex([shape(l["rings"]) for l in fresh])
    salt_idx = ShapeIndex([shape(l["rings"]) for l in salt])

    # --- elevation statistics per hex (land samples and all samples) -----------------------------
    stats_all = [[0, 0.0, 0.0] for _ in range(grid.size)]
    stats_land = [[0, 0.0, 0.0] for _ in range(grid.size)]
    samples_land = [[] for _ in range(grid.size)]  # land altitudes, for the peak height and the valley-floor test
    below_sea = [0] * grid.size  # ETOPO samples below 0 m ...
    below_sum = [0.0] * grid.size  # ... and their altitude sum
    for lat, lon, alt in zip(etopo["lat"], etopo["lon"], etopo["alt"]):
        i = grid.cell_at(*proj(lon, lat))
        if i < 0:
            continue
        if alt < 0:
            below_sea[i] += 1
            below_sum[i] += alt
        for st in (stats_all[i], stats_land[i]) if alt >= LAND_MIN_ALT_M else (stats_all[i],):
            st[0] += 1
            st[1] += alt
            st[2] += alt * alt
        if alt >= LAND_MIN_ALT_M:
            samples_land[i].append(alt)

    def sea_share(i):
        return below_sea[i] / stats_all[i][0] if stats_all[i][0] else 0.0

    def mean_std(st):
        n, s1, s2 = st
        if not n:
            return None, None
        m = s1 / n
        return m, math.sqrt(max(0.0, s2 / n - m * m))

    # --- ownership: majority of 7 sample points --------------------------------------------------
    # The centre plus six points 60% of the way to each corner. Each point is lake, a state, foreign
    # land or other water; the majority decides (the centre breaks ties).
    offsets = [(0.0, 0.0)] + [
        (0.6 * HEX_RADIUS_KM * math.cos(math.radians(60 * k - 30)), 0.6 * HEX_RADIUS_KM * math.sin(math.radians(60 * k - 30)))
        for k in range(6)
    ]
    owner = [WATER] * grid.size
    water = [OCEAN] * grid.size
    salt_share = [0.0] * grid.size
    for i in range(grid.size):
        cx, cy = grid.center(*grid.col_row(i))
        kinds = []
        n_salt = 0
        for dx, dy in offsets:
            x, y = cx + dx, cy + dy
            n_salt += salt_idx.locate(x, y) >= 0
            if lake_idx.locate(x, y) >= 0:
                kinds.append("lake")
            elif (s := state_idx.locate(x, y)) >= 0:
                kinds.append(s)
            elif dropped_idx.locate(x, y) >= 0:
                kinds.append(nsw)
            elif foreign_idx.locate(x, y) >= 0:
                kinds.append(FOREIGN)
            else:
                kinds.append("sea")
        salt_share[i] = n_salt / len(offsets)
        land = [k for k in kinds if not isinstance(k, str)]
        m_all, _ = mean_std(stats_all[i])
        tidal = kinds[0] == "sea" and m_all is not None and (m_all <= 0 or sea_share(i) >= TIDAL_SEA_SHARE)
        if len(land) * 2 > len(kinds) and not tidal:
            home = [k for k in land if k >= 0]
            n_foreign = len(land) - len(home)
            if len(home) > n_foreign or (len(home) == n_foreign and kinds[0] != FOREIGN):
                owner[i] = majority(home, kinds[0])
            else:
                owner[i] = FOREIGN
            water[i] = LAND
        else:
            wet = [k for k in kinds if isinstance(k, str)]
            above_sea = m_all is not None and m_all > 0
            lakeish = "lake" in wet and (above_sea or majority(wet, kinds[0] if kinds[0] in wet else "lake") == "lake")
            water[i] = LAKE if lakeish else OCEAN

    # Sliver fix: a non-lake water hex whose ETOPO mean is above sea level becomes land if at least 4 of its
    # neighbours are land. It takes its land neighbours' majority owner.
    slivers = []
    for i in range(grid.size):
        if water[i] != OCEAN:
            continue
        m, _ = mean_std(stats_all[i])
        land_nb = [owner[j] for j in grid.neighbours(i) if water[j] == LAND]
        if m is not None and m > 0 and sea_share(i) < TIDAL_SEA_SHARE and len(land_nb) >= 4:
            slivers.append((i, Counter(land_nb).most_common(1)[0][0]))
    for i, o in slivers:
        owner[i], water[i] = o, LAND
    print(f"    {len(slivers)} sliver water hexes turned into land")

    # --- elevation, water depth classes and relief -------------------------------------------------
    elev = [0] * grid.size
    relief = [FLAT] * grid.size
    elev_max = [0] * grid.size  # highest land sample (m): snow on high ranges whose mean is held down by valleys
    valley_floor = 0
    no_elev = 0
    for i in range(grid.size):
        if water[i] == LAND:
            m, sd = mean_std(stats_land[i])
            if m is None:
                m, sd = mean_std(stats_all[i])
                m = None if m is None else max(m, 0.0)
            if m is None:
                no_elev += 1
                continue  # elev 0, flat
            elev[i] = round(m)
            relief[i] = classify_relief(max(m, 0.0), sd, max(samples_land[i]) if samples_land[i] else 0.0)
            if relief[i] in (HILLS, MOUNTAINS) and is_valley_floor(samples_land[i]):
                relief[i] -= 1
                valley_floor += 1
            if samples_land[i]:
                elev_max[i] = max(0, round(max(samples_land[i])))
        else:
            m, _ = mean_std(stats_all[i])
            if m is None:
                no_elev += 1
                elev[i] = -4000  # outside the elevation window: assume deep ocean
            elif water[i] != LAKE and below_sea[i]:
                elev[i] = round(below_sum[i] / below_sea[i])
            else:
                elev[i] = min(round(m), 0)
            if water[i] == OCEAN:
                near_land = any(water[j] == LAND for j in grid.neighbours(i))
                water[i] = COAST if near_land or elev[i] > COAST_DEPTH_M else OCEAN
    print(f"    {no_elev} hexes without elevation samples; {valley_floor} valley-floor hexes eased one relief class")

    # --- rainfall model and land cover --------------------------------------------------------------
    lonlat = [proj.inverse(*grid.center(*grid.col_row(i))) for i in range(grid.size)]
    sea_class = {}
    for i in range(grid.size):
        if water[i] in (OCEAN, COAST):
            lon, lat = lonlat[i]
            c = set()
            if lat > -18:
                c.add("north")
            if lon > 141 and lat > -39:
                c.add("east")
            if lat < -31:
                c.add("south")
            if lon < 116:
                c.add("west")
            if c:
                sea_class[i] = c
    dist = coast_distances(grid, water, sea_class)
    cities = [p for p in ne["places"] if (p.get("pop") or 0) >= URBAN_MIN_POP]
    urban_cells = {grid.cell_at(*proj(p["lon"], p["lat"])) for p in cities}
    rain = [0] * grid.size
    cover = [NONE] * grid.size
    for i in range(grid.size):
        if water[i] != LAND or owner[i] < 0:
            continue
        lon, lat = lonlat[i]
        d = {k: dist[k][i] for k in dist}
        rain[i] = rainfall(lat, lon, elev[i], d["north"], d["east"], d["south"], d["west"])
        cover[i] = classify_cover(lat=lat, lon=lon, elev=elev[i], elev_max=elev_max[i], relief=relief[i], rain=rain[i],
                                  d_north=d["north"], d_east=d["east"], salt_share=salt_share[i],
                                  urban=i in urban_cells, h=hash01(i, 11))
    counts = Counter(cover[i] for i in range(grid.size) if owner[i] >= 0)
    names = {cid: key for cid, key, *_ in COVER}
    print("    cover: " + ", ".join(f"{names.get(k, 'none')} {n}" for k, n in counts.most_common()))

    # --- rivers ----------------------------------------------------------------------------------
    def on_land(pt):
        c = grid.cell_at(*pt)
        return c >= 0 and water[c] == LAND

    by_river: dict[tuple, list] = {}
    for r in ne["rivers"]:
        if r["rank"] > 8:
            continue
        line = [proj(lon, lat) for lon, lat in r["line"]]
        if (r.get("featurecla") or "").startswith("Lake Centerline"):
            parts = [run for p in clip_polyline(line, width, height) for run in land_runs(p, on_land)]
        else:
            parts = clip_polyline(line, width, height)
        by_river.setdefault((r["name"], r["rank"]), []).extend(parts)
    rivers = []
    for (name, rank), parts in by_river.items():
        for piece in join_lines(parts):
            if sum(math.dist(a, b) for a, b in zip(piece, piece[1:])) < 1.0:
                continue
            pts = simplify(piece, 4.0)
            if len(pts) >= 2:
                rivers.append({"name": name, "rank": rank, "pts": [round(v, 1) for p in pts for v in p]})

    cover_table = [{"id": NONE, "key": "none", "name": "None", "rule": "Water or foreign land."}] + sorted(
        ({"id": cid, "key": key, "name": name, "color": color, "rule": rule} for cid, key, name, color, rule in COVER),
        key=lambda t: t["id"],
    )
    tables = {
        "water": WATER_TABLE,
        "relief": RELIEF_TABLE,
        "cover": cover_table,
        "notes": {"water": WATER_NOTE, "relief": RELIEF_NOTE, "cover": COVER_NOTE, "rain": RAIN_NOTE},
    }
    states_out = [{"code": s["code"], "abbr": s["abbr"], "name": s["name"]} for s in states]
    write_web(
        "world.json",
        {
            "version": 3,
            "grid": grid.to_dict(),
            "width": round(width, 1),
            "height": round(height, 1),
            "margin": MARGIN_KM,
            "projection": proj.to_dict(),
            "owner": owner,
            "elev": elev,
            "elev_max": elev_max,
            "water": water,
            "relief": relief,
            "cover": cover,
            "tables": tables,
            "states": states_out,
            "rivers": rivers,
        },
    )
    save_interim(
        "_world",
        {
            "grid": grid.to_dict(),
            "projection": proj.to_dict(),
            "owner": owner,
            "states": [s["abbr"] for s in states],
            "water": water,
            "cover": cover,
            "relief": relief,
            "elev": elev,
            "rain": rain,
        },
    )
