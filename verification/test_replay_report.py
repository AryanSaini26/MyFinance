import unittest
from replay_report import PHASES, parse, summarize


def fixture(order):
    samples = " ".join(map(str, range(20, 0, -1)))
    return "".join(
        f"samples_us workers={w} phase={p} by_item=[{samples}]\n"
        f"verified workers={w} phase={p} records={n} elapsed_ms=1000.00 records_per_sec={n}.0 "
        "p50_us=10 p95_us=19 pool_waits=0 mismatches=0\n"
        for w in order for p, n in PHASES.items())


class Report(unittest.TestCase):
    def test_orders_and_median(self):
        trials = [parse(fixture(o), o) for o in [[1, 4], [4, 1]] * 2 + [[1, 4]]]
        trials[0][0]["elapsed_ms"] = 5000
        self.assertEqual(summarize(trials)[0][0]["elapsed_ms"], 1000)
        with self.assertRaises(ValueError):
            summarize(trials[:-1])

    def test_invalid_evidence(self):
        log = fixture([1, 4])
        for invalid in ("", log + log, fixture([4, 1]), log.replace("19 18", "19"),
                        log.replace("p95_us=19", "p95_us=18"), log.replace("1000.00", "1"),
                        log.replace("mismatches=0", "mismatches=1")):
            with self.assertRaises(ValueError):
                parse(invalid, [1, 4])


if __name__ == "__main__":
    unittest.main()
