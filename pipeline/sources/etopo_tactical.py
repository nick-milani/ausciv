import csv

from ..core.missions import BATTLE_MAPS, lonlat_window
from ..core.source import Source, SourceInfo

# Full-resolution ETOPO1 (1 arc-minute, about 1.85 km) for each battle map window, via NOAA ERDDAP. The strategic
# map samples every 5th point; battle maps need every point.
BASE = "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv"


def _file(map_id):
    return f"etopo1_{map_id}.csv"


def _url(box):
    lon0, lat0, lon1, lat1 = box
    return f"{BASE}?altitude%5B({lat0}):1:({lat1})%5D%5B({lon0}):1:({lon1})%5D"


class EtopoTactical(Source):
    info = SourceInfo(
        id="etopo_tactical",
        title="ETOPO1 global relief model, full resolution (battle maps)",
        publisher="NOAA National Centers for Environmental Information (via ERDDAP)",
        homepage="https://www.ncei.noaa.gov/products/etopo-global-relief-model",
        license="Public domain (U.S. Government work)",
        description="Elevation and sea depth every arc-minute (about 1.85 km) around each mission's battle map, "
        "interpolated to the 1 km battle grid for slopes, ranges, cliffs and the coastline.",
        used_for=["Battle map elevation, slopes and coastline"],
    )

    def fetch(self, force=False):
        for map_id, (_, _, centre, size) in BATTLE_MAPS.items():
            self.download(_url(lonlat_window(centre, size)), _file(map_id), force=force)

    def process(self):
        maps = {}
        for map_id, (_, _, centre, size) in BATTLE_MAPS.items():
            lats, lons, alt = [], [], {}
            with open(self.raw_dir / _file(map_id), newline="") as f:
                rows = csv.reader(f)
                next(rows), next(rows)  # header + units
                for la, lo, al in rows:
                    la, lo = round(float(la), 5), round(float(lo), 5)
                    if al != "NaN":
                        alt[(la, lo)] = int(float(al))
            lats = sorted({k[0] for k in alt})
            lons = sorted({k[1] for k in alt})
            grid = [[alt.get((la, lo)) for lo in lons] for la in lats]
            maps[map_id] = {"lat": lats, "lon": lons, "alt": grid}
        return {"vintage": "ETOPO1, 1 arc-minute", "_files": [_file(m) for m in BATTLE_MAPS], "maps": maps}
