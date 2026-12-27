"""Compare two sync test binaries on disposable local databases under peer load."""
import csv
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median
from threading import Event
from urllib.parse import urlsplit

# Preserve the ordering of the existing TestContendedSync schedule.
SCHEDULE = ["fixed2", "fixed16", "adaptive16", "adaptive16", "fixed16",
            "fixed2", "adaptive16", "fixed2", "fixed16"]
ORDER = ["baseline", "direct", "direct", "baseline"]


def database(name):
    value = os.environ.get(name, "")
    url = urlsplit(value)
    if not (url.scheme in {"postgres", "postgresql"} and url.hostname == "127.0.0.1"
            and re.fullmatch(r"/[a-z0-9_]+_test", url.path)
            and url.query in {"", "sslmode=disable"} and not url.fragment):
        raise ValueError(f"{name} must identify a disposable local *_test database")
    return value


def burst(binary, database_url, peer=False):
    pattern = "^8$" if peer else "^(2|16|0)(#0[12])?$"
    try:
        result = subprocess.run(
            [binary, "-test.v", "-test.run=^TestContendedSync$/" + pattern],
            env={**os.environ, "TEST_DATABASE_URL": database_url, "MF_COMPARE": "1"},
            timeout=180, text=True, stdout=subprocess.PIPE)
    except subprocess.TimeoutExpired as error:
        print((error.stdout or b"").decode(errors="replace"), file=sys.stderr)
        raise
    if result.returncode:
        print(result.stdout, file=sys.stderr)
        result.check_returncode()
    policies, bursts = [], []
    for line in result.stdout.splitlines():
        for field, target in ((" POLICY ", policies), (" BURST ", bursts)):
            if field in line:
                target.append(dict(pair.split("=") for pair in line.split(field)[1].split()))
    if [p["name"] + p["workers"] for p in policies] != (["fixed8"] if peer else SCHEDULE):
        raise ValueError("missing or reordered measurements")
    for p, b in zip(policies, bursts, strict=True):
        if (p["retries"] != b["retries"] or p["workers"] != b["workers"]
                or [int(b[k]) for k in ("processes", "jobs", "rows", "events", "mismatches")]
                != [2, 320, 160, 160, 0] or int(p["p99_us"]) > 12_000_000):
            raise ValueError("unexpected burst result")
        p["queue_p95_ms"] = b["queue_p95_ms"]
    return policies


def compare(baseline, direct):
    if os.environ.get("MF_CLAIMS") != "disposable":
        raise ValueError("Both databases will be truncated. Set MF_CLAIMS=disposable.")
    measured, peer = database("TEST_DATABASE_URL"), database("PEER_DATABASE_URL")
    if urlsplit(measured).path == urlsplit(peer).path or urlsplit(measured).port != urlsplit(peer).port:
        raise ValueError("Use distinct databases on the same local PostgreSQL port")
    stop = Event()

    def compete():
        count = 0
        while not stop.is_set():
            burst(baseline, peer, peer=True)
            count += 1
        return count

    rows = []
    with ThreadPoolExecutor(max_workers=1) as pool:
        other = pool.submit(compete)
        try:
            for block, label in enumerate(ORDER, 1):
                binary = baseline if label == "baseline" else direct
                print(f"Block {block}, {label}", file=sys.stderr, flush=True)
                for row in burst(binary, measured):
                    record = dict(block=block, build=label, **row)
                    rows.append(record)
                    # Preserve earlier blocks if a later budget or correctness gate fails.
                    print(record, file=sys.stderr, flush=True)
                if other.done():
                    other.result()
        finally:
            stop.set()
        count = other.result()
        if not count:
            raise ValueError("No competitor burst finished")
        print(f"{count} competing bursts completed", file=sys.stderr)
    writer = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)


def report(path):
    with Path(path).open() as source:
        rows = list(csv.DictReader(source))
    expected = [(str(i), label, key) for i, label in enumerate(ORDER, 1) for key in SCHEDULE]
    if [(r["block"], r["build"], r["name"] + r["workers"]) for r in rows] != expected:
        raise ValueError("Expected four complete runs in ABBA order")
    print("| Policy | Build | Busy retries | Queue p95 ms | Completion p99 ms | Jobs/s |")
    print("| --- | --- | ---: | ---: | ---: | ---: |")
    for key in dict.fromkeys(SCHEDULE):
        for label in ("baseline", "direct"):
            sample = [r for r in rows if r["build"] == label and r["name"] + r["workers"] == key]
            def mid(field):
                return median(float(row[field]) for row in sample)
            print(f"| {sample[0]['name']} {sample[0]['workers']} | {label} | {mid('retries'):g} | {mid('queue_p95_ms'):.1f} "
                  f"| {mid('p99_us') / 1000:.1f} | {mid('jobs_s'):.1f} |")


if __name__ == "__main__":
    if len(sys.argv) == 3:
        compare(*sys.argv[1:])
    elif len(sys.argv) == 2:
        report(sys.argv[1])
    else:
        sys.exit("Usage: compare.py BASELINE_BINARY DIRECT_BINARY > out.csv  or  compare.py out.csv")
