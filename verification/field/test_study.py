"""Generated parser fixtures only. No human observations are stored here."""
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from study import prepare, read, summarize


class StudyTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "parser-fixture.csv"
        prepare(self.path, "a" * 40)
        with self.path.open(newline="") as source:
            self.rows = list(csv.reader(source))

    def report(self):
        with self.path.open("w", newline="") as target:
            csv.writer(target).writerows(self.rows)
        return summarize(*read(self.path))

    def test_empty_schedule_and_no_overwrite(self):
        self.assertEqual(len(self.rows), 26)
        self.assertTrue(all(not any(row[4:]) for row in self.rows[1:]))
        self.assertEqual([r[3] for r in self.rows[5::5]], ["revisit"] * 5)
        self.assertEqual(len({r[3] for r in self.rows[1:21:5]}), 4)
        self.assertIn("No observations", self.report())
        with self.assertRaises(FileExistsError):
            prepare(self.path, "a" * 40)

    def test_missing_duplicate_mixed_or_free_text(self):
        for i, replacement in [
            (1, self.rows[2]), (2, ["b" * 40] + self.rows[2][1:]),
            (3, self.rows[3] + ["notes"]), (0, self.rows[0] + ["name"]),
        ]:
            saved, self.rows[i] = self.rows[i], replacement
            with self.assertRaises(ValueError):
                self.report()
            self.rows[i] = saved
        self.rows.pop()
        with self.assertRaises(ValueError):
            self.report()

    def test_invalid_outcomes_and_unearned_times(self):
        for values in [
            ["", "12", "0", "none", "no"],
            ["assisted", "", "1", "date", "no"],
            ["unaided", "121", "0", "none", "no"],
            ["unaided", "4", "0", "none", "yes"],
            ["unsuccessful", "119", "2", "decision", "no"],
            ["unsuccessful", "", "-1", "none", "no"],
            ["unaided", "8", "0", "free text", "no"],
        ]:
            self.rows[1][4:] = values
            with self.assertRaises(ValueError):
                self.report()

    def test_unaided_median_excludes_assisted_and_missing(self):
        same = [r for r in self.rows[1:] if r[3] == "split"]
        same[0][4:] = ["unaided", "11", "0", "none", "no"]
        same[1][4:] = ["unaided", "16", "1", "amount", "no"]
        same[2][4:] = ["assisted", "100", "2", "equal_total", "yes"]
        same[3][4:] = ["unsuccessful", "", "3", "other", "no"]
        output = self.report()
        self.assertIn("4 sessions started, 0 of 5 complete", output)
        self.assertIn("Compare purchases | 2 | 1 | 1 | 1 | 6 | 13.5 | 1", output)
        self.assertIn("Revise and retest", output)
        self.assertIn("equal_total (1)", output)
        for row in same:
            self.assertNotIn(row[1], output)

    def test_complete_with_no_correct_answers(self):
        for row in self.rows[1:]:
            row[4:] = ["unsuccessful", "", "0", "none", "no"]
        output = self.report()
        self.assertIn("5 of 5 complete", output)
        self.assertIn("0 | 0 | 5 | 0 | 0 | — | 0", output)
        self.assertNotIn("Incomplete study", output)


if __name__ == "__main__":
    unittest.main()
