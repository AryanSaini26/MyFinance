"""Validate paired raw CSVs and write the compact publication table to stdout."""
import csv
import math
from collections import Counter
from pathlib import Path
import re
import sys

groups = {}
traces = {}
order = {}
fields = ["tenant", "rejected", "lag_us", "queue_us", "pool_us", "service_us", "total_us", "recovery_us"]
if not __debug__ or len(sys.argv) != 2:
    raise SystemExit("python3 summarize.py <raw-directory> (without optimization)")
for path in sorted(Path(sys.argv[1]).glob("*.csv")):
    match = re.fullmatch(r"(47[1-6])-([0-3])-([01])-(240|960)-(true|false)-(fifo|cap).csv", path.name)
    assert match, path
    seed, pair, pos, rate, exit_flag, policy = match.groups()
    seed, rate, exit_flag = int(seed), int(rate), int(exit_flag == "true")
    key = seed, rate, exit_flag, policy
    assert key not in groups
    rows = []
    with path.open() as file:
        reader = csv.DictReader(file)
        assert reader.fieldnames == fields
        for record in reader:
            assert record["rejected"] in ("true", "false")
            record["rejected"] = int(record["rejected"] == "true")
            row = {k: int(v) for k, v in record.items()}
            assert min(row.values()) >= 0
            if row["rejected"]:
                assert all(row[k] == 0 for k in fields[3:])
            else:
                assert row["lag_us"] <= row["queue_us"]
                assert row["service_us"] > 0
                assert row["queue_us"] + row["pool_us"] + row["service_us"] <= row["total_us"] + 2
                assert row["recovery_us"] == 0 or 25000 <= row["recovery_us"] <= row["total_us"]
            rows.append(row)
    assert len(rows) == 2 * rate
    assert sum(x["recovery_us"] > 0 for x in rows) == exit_flag
    trace = [x["tenant"] for x in rows]
    expected = Counter([*range(12), 11, 11, 11, 11])
    for start in range(0, len(rows), 16):
        assert Counter(trace[start:start + 16]) == expected
    assert traces.setdefault((seed, rate), trace) == trace
    assert order.setdefault((seed, pair), (rate, exit_flag)) == (rate, exit_flag)
    groups[key] = (int(pair), int(pos), rows)


def p(rows, key, rank):
    values = sorted(r[key] for r in rows)
    return values[math.ceil(len(values) * rank / 100) - 1] if values else ""


def timely(row):
    return 0 < row["total_us"] <= 50000


out = csv.writer(sys.stdout, lineterminator="\n")
out.writerow(["seed", "pair", "position", "rate", "replacement", "policy", "offers", "timely",
              "late", "rejected", "queue_p95_us", "pool_p95_us", "lag_p99_us", "recovery_us",
              *[f"p99_{n}_us" for n in [25, 250, 2500, 10000]],
              *[f"timely_{i}" for i in range(12)]])
assert len(groups) == 48
for (seed, rate, replace, policy), (pair, pos, rows) in sorted(groups.items()):
    other = "fifo" if policy == "cap" else "cap"
    assert groups[seed, rate, replace, other][:2] == (pair, 1 - pos)
    completed = [r for r in rows if not r["rejected"]]
    counts = Counter(r["tenant"] for r in completed if timely(r))
    n = sum(counts.values())
    out.writerow([seed, pair, pos, rate, replace, policy, len(rows), n, len(completed) - n,
                  len(rows) - len(completed), p(completed, "queue_us", 95), p(completed, "pool_us", 95),
                  p(rows, "lag_us", 99), max(r["recovery_us"] for r in rows),
                  *[p([r for r in completed if r["tenant"] // 3 == i], "total_us", 99) for i in range(4)],
                  *[counts[i] for i in range(12)]])
