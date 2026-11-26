"""The Australian map: projection, rainfall model, land-cover rules, the shared per-cell hash, cities and regions."""

import math
import unittest

from pipeline.build import cities, world
from pipeline.build.world import (
    ALPINE, CROPLAND, DUNES, EUCALYPT, FLAT, GIBBER, GRAZING, HILLS, MOUNTAINS, NULLARBOR, PEAKS, RAINFOREST, SALT,
    SAVANNA, SPINIFEX, URBAN, WETLAND, classify_cover, classify_relief, hash01, in_box, rainfall,
)
from pipeline.core.geo import AUSTRALIA, CONUS, Albers, MapProjection
from pipeline.core.hexgrid import HexGrid

INF = math.inf


def cover(**kw):
    base = dict(lat=-25.0, lon=133.0, elev=300.0, elev_max=400.0, relief=FLAT, rain=200.0, d_north=INF, d_east=INF,
                salt_share=0.0, urban=False, h=0.5)
    base.update(kw)
    return classify_cover(**base)


class ProjectionTest(unittest.TestCase):
    def test_round_trip_both_hemispheres(self):
        cases = [(AUSTRALIA, [(132, -25), (115.86, -31.95), (151.21, -33.87), (146.0, -43.0), (142.5, -10.7)]),
                 (CONUS, [(-96, 37.5), (-122.4, 37.8), (-71.0, 42.4)])]
        for prm, pts in cases:
            a = Albers(**prm)
            for lon, lat in pts:
                with self.subTest(prm=prm["lon0"], lon=lon, lat=lat):
                    lo, la = a.inverse(*a(lon, lat))
                    self.assertAlmostEqual(lo, lon, places=9)
                    self.assertAlmostEqual(la, lat, places=9)

    def test_map_orientation(self):
        """Map km: Perth is west of Sydney, Darwin is north (smaller y) of Hobart, Sydney is east of Alice Springs."""
        p = MapProjection(0, 0, 0)
        perth, sydney, darwin, hobart, alice = (p(*q) for q in [(115.86, -31.95), (151.21, -33.87), (130.84, -12.46),
                                                                (147.33, -42.88), (133.88, -23.70)])
        self.assertLess(perth[0], sydney[0])
        self.assertLess(darwin[1], hobart[1])
        self.assertGreater(sydney[0], alice[0])
        self.assertEqual(p.to_dict()["albers"], AUSTRALIA)

    def test_equal_area_scale(self):
        """A 1° × 1° cell near the standard parallels comes out at its spherical area (equal-area projection)."""
        a = Albers()
        lat, lon = -30.0, 135.0
        n = 100  # parallels are arcs in Albers: trace the edges finely
        pts = ([a(lon + k / n, lat) for k in range(n)] + [a(lon + 1, lat - k / n) for k in range(n)]
               + [a(lon + 1 - k / n, lat - 1) for k in range(n)] + [a(lon, lat - 1 + k / n) for k in range(n)])
        area = abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))) / 2
        R = 6371.0088
        sphere = R * R * math.radians(1) * (math.sin(math.radians(lat)) - math.sin(math.radians(lat - 1)))
        self.assertAlmostEqual(area / abs(sphere), 1.0, delta=1e-6)


class RainfallTest(unittest.TestCase):
    def test_shape(self):
        dry_centre = rainfall(-25, 133, 500, 1500, 1200, 900, 1500)
        wet_tropics = rainfall(-16.9, 145.7, 200, 400, 20, INF, INF)
        darwin = rainfall(-12.5, 130.9, 30, 0, 900, INF, INF)
        sydney = rainfall(-33.9, 151.2, 50, INF, 0, 300, INF)
        west_tas = rainfall(-42.2, 145.3, 300, INF, INF, 20, 20)
        self.assertLess(dry_centre, 300)
        self.assertGreater(wet_tropics, 1500)
        self.assertGreater(darwin, 1500)
        self.assertGreater(sydney, 1000)
        self.assertGreater(west_tas, 1400)

    def test_inland_is_drier(self):
        self.assertGreater(rainfall(-30, 151, 300, INF, 50, 400, INF), rainfall(-30, 146, 300, INF, 500, 400, INF))


class CoverRulesTest(unittest.TestCase):
    def test_rules_in_order(self):
        self.assertEqual(cover(urban=True, salt_share=1.0), URBAN)
        self.assertEqual(cover(salt_share=3 / 7), SALT)
        self.assertEqual(cover(salt_share=2 / 7), DUNES if in_box(-25, 133, world.SAND_DESERTS[0]) else cover(salt_share=0))
        self.assertEqual(cover(lat=-36.4, lon=148.3, elev_max=2000, rain=1200), ALPINE)
        self.assertEqual(cover(lat=-41.9, lon=146.6, elev_max=1300, rain=1500), ALPINE)
        self.assertEqual(cover(lat=-17, lon=145.7, rain=2000, d_east=30), RAINFOREST)
        self.assertEqual(cover(lat=-42.2, lon=145.3, rain=2200), RAINFOREST)
        self.assertEqual(cover(lat=-12.6, lon=132.5, elev=5, rain=1400, d_north=world.HEX_STEP_KM), WETLAND)
        self.assertEqual(cover(lat=-15, lon=131, rain=900, d_north=200), SAVANNA)
        self.assertEqual(cover(lat=-33, lon=150, rain=1100, d_east=60), EUCALYPT)
        self.assertEqual(cover(lat=-31.2, lon=128, elev=150, rain=250), NULLARBOR)
        self.assertEqual(cover(lat=-25.5, lon=137.1, rain=200), DUNES)  # Simpson Desert
        self.assertEqual(cover(lat=-26.0, lon=140.0, elev=120, rain=200), GIBBER)  # Sturt Stony Desert
        self.assertEqual(cover(lat=-28.6, lon=141.0, elev=120, rain=200), DUNES)  # Strzelecki dunes win over gibber
        self.assertEqual(cover(lat=-34, lon=146, rain=450, elev=150, h=0.1), CROPLAND)
        self.assertEqual(cover(lat=-34, lon=146, rain=450, elev=150, h=0.9), GRAZING)
        self.assertEqual(cover(lat=-22.5, lon=118, rain=300, relief=HILLS), SPINIFEX)  # Pilbara

    def test_relief_thresholds(self):
        W = world
        self.assertEqual(classify_relief(300, W.HILLS_STD_M - 1), FLAT)
        self.assertEqual(classify_relief(500, W.HILLS_STD_M), HILLS)
        self.assertEqual(classify_relief(700, W.MOUNTAINS_STD_M), MOUNTAINS)
        self.assertEqual(classify_relief(W.MOUNTAINS_MEAN_M, 10), MOUNTAINS)
        self.assertEqual(classify_relief(W.PEAKS_MEAN_M, 10), PEAKS)
        self.assertEqual(classify_relief(900, 200, W.PEAKS_MAX_M), PEAKS)

    def test_desert_edges_are_ragged(self):
        """The ellipse edge moves with the per-hex hash, so neighbouring hexes on the rim can differ."""
        box = world.SAND_DESERTS[4]  # Simpson
        _, lat_n, lat_s, lon_w, lon_e = box
        rim = ((lat_n + lat_s) / 2, lon_e - 0.02)
        self.assertNotEqual(in_box(*rim, box, h=0.0), in_box(*rim, box, h=1.0))


class HashTest(unittest.TestCase):
    def test_matches_web_js_hex_hash01(self):
        """Values computed by web/js/hex.js hash01 (the art and the cover rules must agree per cell)."""
        expected = [(0, 0, 0.0), (1, 0, 0.5081244609318674), (17, 11, 0.4892452391795814),
                    (5210, 11, 0.05158314295113087), (11535, 97, 0.9859487086068839), (123456, 7, 0.24930472834967077)]
        for i, salt, v in expected:
            self.assertEqual(hash01(i, salt), v)


class CitiesTest(unittest.TestCase):
    def test_slug(self):
        self.assertEqual(cities.slug("Alice Springs"), "alice-springs")
        self.assertEqual(cities.slug("Wagga Wagga "), "wagga-wagga")

    def test_nearest_land_moves_a_coastal_city_inland(self):
        g = HexGrid(25.0, 5, 5)
        water = [1] * 25
        owner = [-1] * 25
        for i in (12, 13, 17):
            water[i], owner[i] = 0, 0
        self.assertEqual(cities.nearest_land(g, water, owner, 12), 12)
        self.assertIn(cities.nearest_land(g, water, owner, 7), (12, 13))
        self.assertGreaterEqual(cities.nearest_land(g, water, owner, 0), 0)  # within four rings
        self.assertEqual(cities.nearest_land(g, [1] * 25, [-1] * 25, 12), -1)  # no land at all


if __name__ == "__main__":
    unittest.main()
