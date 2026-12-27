from datetime import date, timedelta
import unittest
from check import HOSTS, window, summary

class ReportTest(unittest.TestCase):
    def test_gaps_partial_runs_and_retries(self):
        first = date(2026, 12, 1)
        last = first + timedelta(days=30)
        rows = [dict(host=h, stage="complete", first_view_ms=500, journey_ms=800, market="provider") for h in HOSTS]
        h = window({}, first, rows)
        h = window(h, last - timedelta(days=2), [dict(rows[0], stage="undo")])
        h = window(h, last - timedelta(days=2), rows)
        h = window(h, last, rows)
        self.assertNotIn(str(first), h["dates"])
        report = summary(h, last)
        self.assertIn("1 / 2|26|500|800 / 800|2 (2)", report)
        self.assertIn("1 / 1|27|500|800 / 800|1 (1)", report)
        self.assertIn("0 / 0|1|—", summary(window({}, last, []), last))
