"""pipeline.check on a tiny synthetic v3 dataset (a 4×3 grid of Australia-shaped data)."""

import copy
import json
import tempfile
import unittest
from pathlib import Path

from pipeline import check


def dataset():
    """Grid 4×3: home land is cells 0, 1, 4, 5 (state 0) and 2, 8, 9 (state 1); cells 3, 7, 11 are sea, cell 6 is a
    lake, cell 10 is foreign land. Seven land hexes cannot hold all 13 covers, so the quality report warns that
    some are never used (the only expected warning)."""
    owner = [0, 0, 1, -1, 0, 0, -1, -1, 1, 1, -2, -1]
    water = [0, 0, 0, 1, 0, 0, 3, 2, 0, 0, 0, 2]
    cover = [1, 2, 4, 0, 5, 7, 0, 0, 9, 11, 0, 0]
    world = {
        "version": 3, "grid": {"radius": 25.0, "cols": 4, "rows": 3}, "width": 170.0, "height": 100.0, "margin": 0,
        "projection": {"min_x": 0.0, "max_y": 0.0, "margin": 0, "albers": {"lat1": -18, "lat2": -36, "lat0": 0, "lon0": 132}},
        "owner": owner, "elev": [10, 20, 300, -50, 40, 100, -2, -20, 400, 60, 30, -900],
        "elev_max": [30, 40, 500, 0, 60, 200, 0, 0, 900, 90, 50, 0],
        "water": water, "relief": [0, 1, 0, 0, 0, 2, 0, 0, 1, 0, 0, 0], "cover": cover,
        "tables": {
            "water": [{"id": i, "name": n} for i, n in enumerate(["Land", "Ocean", "Coast", "Lake"])],
            "relief": [{"id": i, "name": n} for i, n in enumerate(["Flat", "Hills", "Mountains", "Peaks"])],
            "cover": [{"id": 0, "key": "none", "name": "None"}]
            + [{"id": i, "key": k, "name": k, "color": "#123456"} for i, k in enumerate(check.COVER_KEYS) if i],
        },
        "states": [{"code": "AU-NSW", "abbr": "NSW", "name": "New South Wales"}, {"code": "AU-WA", "abbr": "WA", "name": "Western Australia"}],
        "rivers": [{"name": "Murray", "rank": 1, "pts": [1.0, 1.0, 50.0, 30.0]}],
    }
    cities = [
        {"id": "sydney", "name": "Sydney", "full": "Sydney, NSW", "states": ["NSW"], "capital": False, "state_capital": True,
         "x": 1.0, "y": 1.0, "cell": 0, "population": 4_000_000},
        {"id": "canberra", "name": "Canberra", "full": "Canberra, NSW", "states": ["NSW"], "capital": True, "state_capital": False,
         "x": 40.0, "y": 40.0, "cell": 5, "population": 300_000},
        {"id": "perth", "name": "Perth", "full": "Perth, WA", "states": ["WA"], "capital": False, "state_capital": True,
         "x": 90.0, "y": 1.0, "cell": 2, "population": 200_000},
    ]
    states = [{"abbr": "NSW", "hexes": 4, "largest_city": "sydney", "capital": "sydney"},
              {"abbr": "WA", "hexes": 3, "largest_city": "perth", "capital": "perth"}]
    nation = {"name": "Australia", "year": 2045, "vintage": "v", "nation": {"population": 4_500_000}, "yields": []}
    regions = {"version": 1, "regions": [
        {"id": "a", "mission": 1, "name": "A", "tier": "Extract", "lonlat": None, "bbox": [0, 0, 50, 50], "cells": [0, 1]},
        {"id": "b", "mission": 2, "name": "B", "tier": "Refine", "lonlat": None, "bbox": [0, 0, 90, 90], "cells": [2, 8, 9]},
    ]}
    return {"world.json": world, "cities.json": cities, "states.json": states, "nation.json": nation,
            "regions.json": regions}, {}


class CheckTest(unittest.TestCase):
    def run_check(self, web, interim):
        with tempfile.TemporaryDirectory() as tmp:
            wd, idir = Path(tmp) / "web", Path(tmp) / "interim"
            wd.mkdir()
            idir.mkdir()
            for name, doc in web.items():
                if doc is not None:
                    (wd / name).write_text(json.dumps(doc))
            for name, doc in interim.items():
                (idir / f"{name}.json").write_text(json.dumps(doc))
            return check.run(wd, idir, quiet=True, builder_checks_=[])

    def levels(self, rep, level):
        return [m for lv, m in rep.lines if lv == level]

    def test_clean_dataset_passes(self):
        rep = self.run_check(*dataset())
        self.assertEqual(self.levels(rep, "FAIL"), [])
        self.assertEqual([m for m in self.levels(rep, "WARN") if "never used" not in m], [])

    def test_missing_required_fails(self):
        web, interim = dataset()
        web["states.json"] = None
        self.assertTrue(self.run_check(web, interim).failed)

    def test_missing_regions_is_a_note(self):
        web, interim = dataset()
        web["regions.json"] = None
        rep = self.run_check(web, interim)
        self.assertFalse(rep.failed)
        self.assertTrue(any("regions.json" in m for m in self.levels(rep, "NOTE")))

    def test_v2_world_fails(self):
        web, interim = dataset()
        web["world.json"]["version"] = 2
        rep = self.run_check(web, interim)
        self.assertTrue(any("version" in m for m in self.levels(rep, "FAIL")))

    def test_contract_violations(self):
        cases = {
            "owner out of range": lambda w: w["world.json"]["owner"].__setitem__(0, 7),
            "relief on water": lambda w: w["world.json"]["relief"].__setitem__(3, 2),
            "cover on water": lambda w: w["world.json"]["cover"].__setitem__(3, 4),
            "cover on foreign land": lambda w: w["world.json"]["cover"].__setitem__(10, 4),
            "cover id too big": lambda w: w["world.json"]["cover"].__setitem__(0, 14),
            "water above sea level": lambda w: w["world.json"]["elev"].__setitem__(3, 500),
            "missing projection": lambda w: w["world.json"].pop("projection"),
            "bad albers": lambda w: w["world.json"]["projection"]["albers"].pop("lon0"),
            "cover table key": lambda w: w["world.json"]["tables"]["cover"][3].__setitem__("key", "prairie"),
            "cover table short": lambda w: w["world.json"]["tables"]["cover"].pop(),
            "duplicate abbr": lambda w: w["world.json"]["states"][1].__setitem__("abbr", "NSW"),
            "river rank not int": lambda w: w["world.json"]["rivers"][0].__setitem__("rank", "x"),
            "city on water": lambda w: w["cities.json"][1].__setitem__("cell", 3),
            "city in the wrong state": lambda w: w["cities.json"][2].__setitem__("states", ["NSW"]),
            "city unknown state": lambda w: w["cities.json"][0].__setitem__("states", ["XX"]),
            "duplicate city id": lambda w: w["cities.json"][1].__setitem__("id", "sydney"),
            "cities unsorted": lambda w: w["cities.json"].reverse(),
            "two capitals": lambda w: w["cities.json"][0].__setitem__("capital", True),
            "population not int": lambda w: w["cities.json"][0].__setitem__("population", "4M"),
            "states out of order": lambda w: w["states.json"].reverse(),
            "states hex count": lambda w: w["states.json"][0].__setitem__("hexes", 9),
            "nation year": lambda w: w["nation.json"].__setitem__("year", "2045"),
            "region off land": lambda w: w["regions.json"]["regions"][0]["cells"].append(3),
            "region missions out of order": lambda w: w["regions.json"]["regions"].reverse(),
            "region bad bbox": lambda w: w["regions.json"]["regions"][0].__setitem__("bbox", [50, 0, 0, 50]),
        }
        for label, mutate in cases.items():
            web, interim = dataset()
            web = copy.deepcopy(web)
            mutate(web)
            with self.subTest(label):
                self.assertTrue(self.run_check(web, interim).failed, label)

    def test_quality_warnings(self):
        web, interim = dataset()
        web["world.json"]["cover"][1] = 0  # home land without cover
        web["world.json"]["rivers"].append({"name": "Lost", "rank": 5, "pts": [-500.0, -500.0, -400.0, -450.0]})
        rep = self.run_check(web, interim)
        warns = " | ".join(self.levels(rep, "WARN"))
        self.assertFalse(rep.failed)
        for text in ("no cover", "never used", "outside the map"):
            self.assertIn(text, warns)


if __name__ == "__main__":
    unittest.main()
