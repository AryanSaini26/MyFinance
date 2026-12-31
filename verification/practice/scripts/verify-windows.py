"""Cross-check the browser's matcher using SciPy on date and amount projections."""

import csv
import hashlib
import json
import subprocess
import sys
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import maximum_bipartite_matching

ROOT = Path(__file__).resolve().parents[1]
JS = """
import fs from 'node:fs'
import {postingWindow, windowSensitivity} from './public/myfinance/posting-window.mjs'
const [a,b] = JSON.parse(fs.readFileSync(0,'utf8'))
const report = windowSensitivity(a,b)
const matches = report.windows.map(({days}) =>
    postingWindow(a,b,days).matches.map(m=>[m.statement,m.ledger,m.forced]))
console.log(JSON.stringify({report,matches}))
"""


def graph(left, right):
    # An independent, uncompressed occurrence graph. Repeated dates retain every row.
    by_amount = defaultdict(list)
    for j, (_, value) in enumerate(right):
        by_amount[value].append(j)
    for i, (day, value) in enumerate(left):
        for j in by_amount[value]:
            gap = abs((day - right[j][0]).days)
            if gap <= 7:
                yield i, j, gap


def size(mat):
    return int((maximum_bipartite_matching(mat, perm_type="column") >= 0).sum())


def verify(left, right):
    def records(rows):
        return [
            dict(line=i, day=d.isoformat(), amount=v) for i, (d, v) in enumerate(rows)
        ]

    raw = subprocess.check_output(
        ["node", "--input-type=module", "-e", JS],
        cwd=ROOT,
        input=json.dumps([records(left), records(right)]).encode(),
    )
    actual = json.loads(raw)
    edges = list(graph(left, right))
    tested = 0
    exact = set()
    windows = []
    for days in range(8):
        possible = {(i, j) for i, j, gap in edges if gap <= days}
        rows, cols = zip(*sorted(possible)) if possible else ([], [])
        matrix = csr_matrix(
            ([1] * len(rows), (rows, cols)), shape=(len(left), len(right))
        )
        count = size(matrix)
        pairs = actual["matches"][days]
        if (
            len(pairs) != count
            or len({p[0] for p in pairs}) != count
            or len({p[1] for p in pairs}) != count
            or any((i, j) not in possible for i, j, _ in pairs)
        ):
            raise ValueError("Infeasible pairing or cardinality disagreement")
        # Removing a fixed edge reduces the optimum. Test every selected edge within
        # its independent amount group. Isolated pairs need no second solver run.
        groups = defaultdict(list)
        incoming = defaultdict(int)
        for i, j in possible:
            groups[left[i][1]].append((i, j))
            incoming[j] += 1
        fixed = set()
        cache = {}
        templates = {}
        for i, j, claim in pairs:
            required = True
            if incoming[j] > 1 or matrix.indptr[i + 1] - matrix.indptr[i] > 1:
                day, amount = left[i]
                # Interchanging two equal occurrences on the same side is a graph
                # automorphism. Removing either edge between the same two date
                # buckets therefore has the same effect on maximum size.
                key = (amount, day, right[j][0])
                if key not in cache:
                    if amount not in templates:
                        group = groups[amount]
                        a = {x: n for n, x in enumerate(sorted({x for x, _ in group}))}
                        b = {y: n for n, y in enumerate(sorted({y for _, y in group}))}
                        u, v = zip(*[(a[x], b[y]) for x, y in group])
                        mat = csr_matrix(([1] * len(u), (u, v)), shape=(len(a), len(b)))
                        templates[amount] = (a, b, mat, size(mat))
                    a, b, mat, best = templates[amount]
                    alternate = mat.copy()
                    alternate[a[i], b[j]] = 0
                    alternate.eliminate_zeros()
                    cache[key] = size(alternate) < best
                    tested += 1
                required = cache[key]
            if claim != required:
                raise ValueError("Fixed pair disagreement")
            if required:
                fixed.add((i, j))
        if not days:
            exact = fixed
        windows.append(
            dict(
                days=days,
                matched=count,
                forced=len(fixed),
                displaced=len(exact - fixed),
            )
        )
    first_best = next(
        w["days"] for w in windows if w["matched"] == windows[-1]["matched"]
    )
    if actual["report"] != dict(
        format="myfinance.windows.v1",
        windows=windows,
        firstBest=first_best,
        statementRows=len(left),
        ledgerRows=len(right),
    ):
        raise ValueError("Date-window comparison disagreed")
    return dict(**actual["report"], edge_deletions=tested)


def main(path):
    # Only read the normalized, public two-column Chicago CSV produced by payments.py.
    with path.open(newline="") as f:
        data = []
        for day, value in csv.reader(f):
            cents = Decimal(value) * 100
            if cents != int(cents) or abs(cents) > 2**53 - 1:
                raise ValueError("Expected integer cents")
            data.append((date.fromisoformat(day), int(cents)))
    if len(data) != 50_000:
        raise ValueError("This comparison needs 50,000 payments")
    batches = []
    for start in range(0, len(data), 5000):
        left = data[start : start + 5000]
        right = [
            (d + timedelta(days=i % 5), v)
            for i, (d, v) in enumerate(left, start)
            if i % 101
        ]
        batches.append(verify(left, right))
        print(f"Verified batch {len(batches)} of 10", file=sys.stderr, flush=True)
    return dict(
        normalized_sha256=hashlib.sha256(path.read_bytes()).hexdigest(), batches=batches
    )


if __name__ == "__main__":
    print(json.dumps(main(Path(sys.argv[1])), indent=2))
