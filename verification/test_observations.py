import unittest

from replay_report import activity_table, observations, parse, PHASES
from test_replay_report import fixture


class Activity(unittest.TestCase):
    def setUp(self):
        self.rows = parse(fixture([1, 4]), [1, 4])
        q = " ".join(map(str, range(20)))
        self.log = "".join(
            f"activity workers={w} phase={p} polls=10 active=5 lock=1 io=1 lw=1 "
            f"other=0 runnable=2 pool_us=50 queue_us=[{q}]\n"
            for w in (1, 4) for p in PHASES)

    def test_pair_before_sorting(self):
        observations(self.log, self.rows)
        self.assertEqual(self.rows[0]["queue_p95_us"], 18)
        self.assertEqual(self.rows[0]["completion_p95_us"], 20)
        self.assertIn("| 50 | 5 | 5 | 5 | 0 | 10 |", activity_table([self.rows] * 5))

    def test_reject_corruption(self):
        for bad in ("", self.log * 2, self.log.replace("active=5", "active=4"),
                    self.log.replace("io=1", "io=1 io=1"), self.log.replace(" 19]", "]"),
                    self.log.replace(" 19]", " 1000010]"), self.log.replace("lock=1", "lock=-1"),
                    self.log.replace("workers=1", "workers=4")):
            with self.subTest(test=bad[:140]), self.assertRaises(ValueError):
                observations(bad, self.rows)


if __name__ == "__main__":
    unittest.main()
