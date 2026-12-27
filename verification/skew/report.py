"""Verify and summarize the complete randomized statement experiment."""
from pathlib import Path
import csv
import math
import re
import statistics

root = Path(__file__).parent
sizes = (25, 250, 2500, 10000)
workers = (1, 2, 4, 8)
groups = {}
for path in sorted((root / "observations").glob("*.csv")):
    match = re.fullmatch(r"r([12])-[0-7]-w([1248])-exit(true|false).csv", path.name)
    assert match, path
    run, count, exit_flag = match.groups()
    with path.open() as data:
        records = list(csv.DictReader(data))
    assert sum(r.pop("reassigned") == "true" for r in records) == int(exit_flag == "true")
    rows = [{k:int(v) for k,v in r.items()} for r in records]
    assert len(rows) == 400 and all(sum(r["rows"] == n for r in rows) == 100 for n in sizes)
    assert all(min(r.values()) >= 0 and r["service_us"] > 0 and
               r["queue_us"] + r["pool_us"] + r["service_us"] <= r["total_us"] + 2 for r in rows)
    key = (int(count), exit_flag)
    rounds = groups.setdefault(key, {})
    assert run not in rounds
    rounds[run] = rows

def quantile(rows, field, q=.95):
    return sorted(r[field+"_us"] for r in rows)[math.ceil(q*len(rows))-1] / 1000

print("""# Statement comparison under skew

Two randomized rounds. Each cell contains 200 reads per tenant and a fixed pool of four connections. Times are nearest-rank milliseconds. End-to-end includes the wait behind earlier requests in a 400-request burst. Service covers query and decoding. Throughput is the mean of the two burst rates.

| Exit | Workers | Checks/s | Worst tenant total p99 | Queue p95 | Pool p95 | Longest lock observed |
|---|---:|---:|---:|---:|---:|---:|""")
detail = []
for mode in ["false","true"]:
    previous = None
    slower = penalty = None
    for w in workers:
        rounds = groups[w,mode]
        assert len(rounds) == 2
        rows = sum(rounds.values(), [])
        rate = statistics.mean(4e8/max(r["total_us"] for r in run) for run in rounds.values())
        worst = 0
        for size in sizes:
            sample = [r for r in rows if r["rows"] == size]
            worst = max(worst, quantile(sample,"total",.99))
            cells = [mode, w, size] + [f"{quantile(sample,key,p):.3f}" for key in ("total","service","queue","pool") for p in (.95,.99)]
            detail.append("| " + " | ".join(map(str,cells))+" |")
        if previous:
            if rate < previous[0] and slower is None:
                slower = w
            if worst > previous[1] and penalty is None:
                penalty = w
        previous = rate, worst
        print(f"| {mode} | {w} | {rate:.1f} | {worst:.3f} | {quantile(rows,'queue'):.3f} | {quantile(rows,'pool'):.3f} | {quantile(rows,'lock_observed',1):.3f} |")
    groups[mode] = (slower,penalty)
print()
for mode, label in [("false","Uninterrupted"), ("true","With replacement")]:
    slower,penalty = groups[mode]
    if slower is None and penalty is None:
        print(f"{label} runs gained throughput and reduced worst-tenant p99 at every tested step.\n")
    else:
        print(f"{label} runs first lost throughput at {slower or 'no tested step'} workers. Worst-tenant p99 first rose at {penalty or 'no tested step'} workers.\n")
print("""## Per-tenant observations

| Exit | Workers | Entries | Total p95 | Total p99 | Service p95 | Service p99 | Queue p95 | Queue p99 | Pool p95 | Pool p99 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|""")
print("\n".join(detail))
print("""
## Scope and reproduction

The fixture used PostgreSQL 16.16 and Go 1.26.12 on a shared nine-logical-CPU runner. One synthetic tenant per size. Each tenant has a dedicated account with posted CAD debits. Every response must match the expected count and closing balance. Each round shuffles configuration order and reuses one shuffled queue across configurations. The exit variant ends one worker goroutine after connection checkout at request 134. Its replacement reclaims that request. This measures a controlled worker exit before a read, not a process crash during a commit.

A separate read-only connection samples waiting PostgreSQL heavyweight locks every 2 ms. The recorded value is the longest observed wait per request. Zero means no wait was sampled. Brief waits may be missed. Connection acquisition includes opening new connections. Queue and service samples are separate. The slowest tenant can vary across configurations. Two rounds are descriptive and do not establish a capacity limit.

To repeat in a fresh checkout with a disposable migrated loopback database ending in `_test`, set `TEST_DATABASE_URL` and an empty `MF_SKEW_DIR`. Run `go test -count=1 -v -run '^TestStatementSkew$' ./cmd/sync` from `services/sync`. Use the new directory as `observations` beside this script. From the repository root run `python3 verification/skew/report.py` to reproduce this report from all 16 CSVs.
""".rstrip())
