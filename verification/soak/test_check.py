"""Boundary tests use invented log lines only."""

import unittest
from check import check

MIXED = """MIXED elapsed_s=7200.00 deliveries=57600 rate=8 accounts=9 rows=28801 changes=28801 pending=0 recovery_s=125.00 p95_us=7200 p99_us=250000 queue_p99_us=125000 queue_max_us=198000
--- PASS: TestMixedRecovery (7200.2s)
"""
STEADY = """SUSTAINED mode=wall elapsed_s=7200 p95_us=100 p99_us=300 rows=3600 events=3600 outstanding=0 stats={Limit:2 Active:0 Completed:7200 Errors:0}
--- PASS: TestSteadyReplay (7200.1s)
"""


class Receipts(unittest.TestCase):
    def test_exact_limits(self):
        self.assertFalse(check(MIXED, "mixed")["violations"])
        self.assertFalse(check(STEADY, "wall")["violations"])

    def test_fast_does_not_count_as_wall(self):
        with self.assertRaises(ValueError):
            check(STEADY.replace("wall", "fast"), "wall")

    def test_missing_duplicate_short_failed(self):
        for text in [
            "",
            MIXED * 2,
            MIXED.replace("7200.00", "7199.99"),
            MIXED.replace("PASS", "FAIL"),
            MIXED.replace("125.00", "nan"),
        ]:
            with self.assertRaises(ValueError):
                check(text, "mixed")

    def test_wrong_pressure(self):
        with self.assertRaises(ValueError):
            check(STEADY.replace("Errors:0", "Errors:1"), "wall")

    def test_violations(self):
        for old, new in [
            ("250000", "250001"),
            ("pending=0", "pending=1"),
            ("125.00", "126"),
            ("125000", "125001"),
            ("rows=28801", "rows=28800"),
        ]:
            self.assertEqual(
                len(check(MIXED.replace(old, new), "mixed")["violations"]), 1
            )


if __name__ == "__main__":
    unittest.main()
