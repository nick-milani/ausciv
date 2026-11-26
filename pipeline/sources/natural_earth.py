from ..core.geo import bbox_intersects, geojson_lines, geojson_rings, load_geojson
from ..core.source import Source, SourceInfo

# Pinned to a release tag so the content (and sha256) cannot change under the same URL.
TAG = "v5.1.2"
BASE = f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/{TAG}/geojson"
BBOX = (106.0, -48.0, 160.0, -6.0)  # lon/lat window around Australia and the map margin
HOME = "AUS"  # ADM0_A3 of the playable country


class NaturalEarth(Source):
    info = SourceInfo(
        id="natural_earth",
        title="Natural Earth 1:50m (countries, states, lakes, rivers, places)",
        publisher="Natural Earth",
        homepage="https://www.naturalearthdata.com/",
        license="Public domain",
        description="Australia's states and territories (land and borders), neighbouring countries (Indonesia, "
        "Timor-Leste, Papua New Guinea, New Zealand; shown fogged), lakes (including the inland salt lakes), major "
        f"rivers and populated places. Files are pinned to the natural-earth-vector release {TAG}.",
        used_for=["Land, coastline and state borders", "Foreign land", "Lakes and salt lakes", "Rivers", "Cities"],
    )

    FILES = [
        "ne_50m_admin_0_countries",
        "ne_50m_admin_1_states_provinces",
        "ne_50m_lakes",
        "ne_50m_rivers_lake_centerlines",
        "ne_50m_populated_places",
    ]

    def _path(self, name):
        return f"{TAG}/{name}.geojson"

    def fetch(self, force=False):
        for name in self.FILES:
            self.download(f"{BASE}/{name}.geojson", self._path(name), force=force)

    def _features(self, name):
        return load_geojson(self.raw_dir / self._path(name))

    def process(self):
        # Every other country with land in the window (Indonesia, Timor-Leste, PNG, New Zealand...), keeping only its
        # rings there, so foreign coasts inside the map are land rather than sea.
        countries = []
        for f in self._features("ne_50m_admin_0_countries"):
            if f["properties"].get("ADM0_A3") == HOME:
                continue
            rings = [r for r in geojson_rings(f["geometry"]) if bbox_intersects(r, BBOX)]
            if rings:
                countries.append({"name": f["properties"]["ADMIN"], "rings": rings})
        # Australia's states and territories. Small external territories (Jervis Bay, offshore islands) without a
        # postal code are dropped; the ACT is kept.
        states = []
        for f in self._features("ne_50m_admin_1_states_provinces"):
            p = f["properties"]
            if p.get("adm0_a3") != HOME:
                continue
            rings = [r for r in geojson_rings(f["geometry"]) if bbox_intersects(r, BBOX)]
            abbr = (p.get("postal") or "").strip()
            if rings and abbr:
                states.append({"name": p.get("name"), "abbr": abbr, "code": p.get("iso_3166_2") or abbr, "rings": rings})
        lakes = []
        for f in self._features("ne_50m_lakes"):
            rings = geojson_rings(f["geometry"])
            if rings and bbox_intersects(rings[0], BBOX):
                p = f["properties"]
                lakes.append({"name": p.get("name"), "featurecla": p.get("featurecla"), "rings": rings})
        rivers = []
        for f in self._features("ne_50m_rivers_lake_centerlines"):
            p = f["properties"]
            for line in geojson_lines(f["geometry"]):
                if bbox_intersects(line, BBOX):
                    rivers.append(
                        {"name": p.get("name"), "rank": p.get("scalerank", 10), "featurecla": p.get("featurecla"), "line": line}
                    )
        places = []
        for f in self._features("ne_50m_populated_places"):
            p = f["properties"]
            if p.get("ADM0_A3") != HOME:
                continue
            lon, lat = f["geometry"]["coordinates"][:2]
            places.append({
                "name": p.get("NAME"), "state": p.get("ADM1NAME"), "lon": round(lon, 4), "lat": round(lat, 4),
                "pop": p.get("POP_MAX"), "capital": p.get("FEATURECLA") or "", "scalerank": p.get("SCALERANK"),
            })
        print(f"    {len(states)} states/territories, {len(countries)} other countries, {len(lakes)} lakes, "
              f"{len(rivers)} river lines, {len(places)} places")
        return {
            "vintage": f"Natural Earth {TAG} (1:50m)",
            "_files": [self._path(n) for n in self.FILES],
            "countries": countries,
            "states": states,
            "lakes": lakes,
            "rivers": rivers,
            "places": places,
        }
