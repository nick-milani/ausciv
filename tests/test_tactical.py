"""Battle maps: ground rules, noise determinism, interpolation, drainage."""

import unittest

from pipeline.build import tactical as T


class GroundRulesTest(unittest.TestCase):
    def g(self, **kw):
        base = dict(water=False, elev=200.0, near_sea=False, sea_km=50, slope=5.0, scrub=0.0, crag=0.0, drain=1)
        base.update(kw)
        return T.classify_ground(**base)

    def test_rules(self):
        self.assertEqual(self.g(water=True, elev=-20), 0)
        self.assertEqual(self.g(water=True, elev=-3), 1)
        self.assertEqual(self.g(near_sea=True, elev=3), 2)
        self.assertEqual(self.g(elev=3, sea_km=5), 3)
        self.assertEqual(self.g(slope=80), 8)
        self.assertEqual(self.g(slope=40, crag=0.6), 8)
        self.assertEqual(self.g(slope=40, crag=0.1), 7)
        self.assertEqual(self.g(drain=T.CREEK_AREA + 1), 6)
        self.assertEqual(self.g(scrub=0.5), 5)
        self.assertEqual(self.g(), 4)

    def test_blocked_ground_has_zero_cost(self):
        costs = {g: c for g, _, _, c, _ in T.GROUND}
        self.assertEqual(costs[0], 0)
        self.assertEqual(costs[8], 0)
        self.assertGreater(costs[4], 0)


class NoiseTest(unittest.TestCase):
    def test_deterministic_and_bounded(self):
        a = [T.value_noise(x * 0.37, x * 0.11, 5) for x in range(200)]
        b = [T.value_noise(x * 0.37, x * 0.11, 5) for x in range(200)]
        self.assertEqual(a, b)
        self.assertTrue(all(0 <= v < 1 for v in a))
        self.assertTrue(all(-1 <= T.fbm(x * 0.3, 1.7, 9) <= 1 for x in range(100)))

    def test_bilinear(self):
        lats, lons = [0.0, 1.0], [0.0, 1.0]
        grid = [[0, 10], [20, 30]]
        self.assertAlmostEqual(T.bilinear(grid, lats, lons, 0.5, 0.5), 15.0)
        self.assertAlmostEqual(T.bilinear(grid, lats, lons, 0.0, 1.0), 10.0)
        self.assertAlmostEqual(T.bilinear([[None, 0], [0, 0]], lats, lons, 0.0, 0.0), -20.0)  # missing = sea

    def test_flow_runs_downhill(self):
        # A 3×3 bowl draining to the centre-bottom cell.
        elev = [9, 8, 9, 8, 5, 8, 7, 1, 7]
        acc = T.flow_accumulation(3, 3, elev, [True] * 9)
        self.assertEqual(max(acc), acc[7])
        self.assertEqual(acc[7], 9)


if __name__ == "__main__":
    unittest.main()
