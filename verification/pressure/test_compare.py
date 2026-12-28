"""Run with python3 -B -m unittest discover -s verification/pressure."""
import csv
import io
import os
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import compare

OBSERVATIONS = Path(__file__).with_name("observations.csv")


class ComparisonTests(unittest.TestCase):
    def test_loopback_guard(self):
        for url in ("postgres://example.org/fixture_test", "postgres://127.0.0.1/home",
                    "postgres://127.0.0.1/fixture_test?host=elsewhere",
                    "postgres://127.0.0.1/fixture_test#unused"):
            with self.subTest(url=url), patch.dict(os.environ, TEST_DATABASE_URL=url):
                with self.assertRaises(ValueError):
                    compare.database("TEST_DATABASE_URL")

    def test_distinct_databases_required(self):
        uri = "postgres://127.0.0.1/fixture_test"
        with patch.dict(os.environ, MF_PRESSURE_PROFILE="disposable",
                        TEST_DATABASE_URL=uri, PEER_DATABASE_URL=uri):
            with self.assertRaisesRegex(ValueError, "distinct"):
                compare.compare(None)

    def test_recorded_table(self):
        with redirect_stdout(io.StringIO()) as text:
            compare.report(OBSERVATIONS)
        self.assertIn(text.getvalue(), OBSERVATIONS.with_name("README.md").read_text())

    def test_corrupt_measurements(self):
        with OBSERVATIONS.open() as raw:
            data = list(csv.DictReader(raw))
        for key in ("queue_us", "injected_429", "block", "joined", "item_deferred"):
            with self.subTest(key=key), tempfile.TemporaryDirectory() as work:
                path = Path(work) / "bad.csv"
                with path.open("w") as out:
                    writer = csv.DictWriter(out, fieldnames=list(data[0]))
                    writer.writeheader()
                    writer.writerow({**data[0], key: "13"})
                    writer.writerows(data[1:])
                with self.assertRaises(ValueError):
                    compare.report(path)
