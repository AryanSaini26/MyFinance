"""Measure queue-only grouping on two migrated, disposable loopback databases."""
import csv
import json
import os
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from statistics import median
from tempfile import TemporaryDirectory
from threading import Event
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
BASE = "82b45443bb4344e78830e9c6843f0f91989d55ed"
ORDER = "ABBA" + "BAAB" + "ABBA"
MODES = ("adaptive", "throttled")


def database(key):
    uri = os.environ.get(key, "")
    u = urlsplit(uri)
    if not (u.scheme in {"postgres", "postgresql"} and u.hostname == "127.0.0.1"
            and re.fullmatch(r"/[a-z0-9_]+_test", u.path)
            and u.query in {"", "sslmode=disable"} and not u.fragment):
        raise ValueError("Use two disposable local *_test databases")
    return uri


def build(work):
    source = work / "sync"
    shutil.copytree(ROOT / "services/sync", source)
    store = "services/sync/internal/syncer/store.go"
    for name in ("B", "A"):
        if name == "A":
            # Keep counters and harness identical. Swap just the request implementation.
            original = subprocess.check_output(["git", "show", BASE + ":" + store], cwd=ROOT)
            (source / "internal/syncer/store.go").write_bytes(original)
        subprocess.run(["go", "test", "-c", "-o", work / name, "./internal/syncer"],
                       cwd=source, check=True)


def run(binary, dsn, pattern):
    result = subprocess.run([binary, "-test.v", "-test.run=" + pattern],
                            env={**os.environ, "TEST_DATABASE_URL": dsn,
                                 "MF_PRESSURE_PROFILE": "disposable"},
                            text=True, stdout=subprocess.PIPE, timeout=150)
    if result.returncode or "--- SKIP:" in result.stdout:
        print(result.stdout, file=sys.stderr)
        raise RuntimeError("workload failed or skipped")
    return result.stdout


def compare(work):
    if os.getenv("MF_PRESSURE_PROFILE") != "disposable":
        raise ValueError("Both databases will be truncated. Set MF_PRESSURE_PROFILE=disposable")
    url, peer = database("TEST_DATABASE_URL"), database("PEER_DATABASE_URL")
    if urlsplit(url).path == urlsplit(peer).path or urlsplit(url).port != urlsplit(peer).port:
        raise ValueError("Use distinct databases on one PostgreSQL server")
    build(work)
    stop = Event()

    def compete():
        count = 0
        while not stop.is_set():
            text = run(work / "A", peer, "^TestContendedSync$/^8$")
            if text.count("rows=160 events=160 mismatches=0") != 1:
                raise ValueError("missing peer result")
            count += 1
        return count

    writer = None
    with ThreadPoolExecutor(max_workers=1) as executor:
        other = executor.submit(compete)
        try:
            for block, name in enumerate(ORDER, 1):
                print(f"Block {block} {name}", file=sys.stderr, flush=True)
                text = run(work / name, url, "^TestPressureProfile$")
                data = re.findall(r" PROFILE (\w+) (\{.*\})", text)
                if tuple(mode for mode, _ in data) != MODES:
                    raise ValueError("incomplete run")
                for mode, raw in data:
                    row = dict(block=block, build=name, mode=mode, **json.loads(raw))
                    if writer is None:
                        writer = csv.DictWriter(sys.stdout, fieldnames=list(row), lineterminator="\n")
                        writer.writeheader()
                    writer.writerow(row)
                    sys.stdout.flush()
                if other.done():
                    other.result()
        finally:
            stop.set()
        count = other.result()
        if not count:
            raise ValueError("competitor never ran")
        print(f"Peer bursts {count}", file=sys.stderr)


def report(path):
    with Path(path).open() as raw:
        rows = list(csv.DictReader(raw))
    if [(int(r["block"]), r["build"], r["mode"]) for r in rows] != [
            (i, c, mode) for i, c in enumerate(ORDER, 1) for mode in MODES]:
        raise ValueError("partial or reordered blocks")
    for r in rows:
        x = {k: int(v) for k, v in r.items() if k not in {"mode", "build"}}
        phases = sum(x[k + "_us"] for k in ("queue", "retry", "claim", "provider", "publish"))
        if not (min(x.values()) >= 0 and 0 <= x["p99_us"] - phases <= 4
                and 0 < x["p99_us"] <= 12_000_000
                and x["retries"] == x["db_busy"] + x["item_deferred"] + x["limit_deferred"]
                and x["joined"] <= x["item_deferred"] + x["limit_deferred"]
                and (r["build"] == "B" or x["joined"] == 0)
                and x["observed_429"] == x["injected_429"] == (16 if r["mode"] == "throttled" else 0)):
            raise ValueError("invalid observation")
    print("| Mode | Build | Joined | Pool waits | Pool wait s | Retries | p99 ms | Quiet p99 ms |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for mode in MODES:
        for version in ("A", "B"):
            sample = [r for r in rows if r["mode"] == mode and r["build"] == version]
            def mid(k):
                return median(int(r[k]) for r in sample)
            print(f"| {mode} | {version} | {mid('joined'):g} | {mid('pool_waits'):g} | "
                  f"{mid('pool_wait_us')/1e6:.2f} | {mid('retries'):g} | {mid('p99_us')/1000:.1f} | "
                  f"{mid('cold_p99_us')/1000:.1f} |")


if __name__ == "__main__":
    if len(sys.argv) == 2:
        report(sys.argv[1])
    elif len(sys.argv) == 1:
        with TemporaryDirectory() as work:
            compare(Path(work))
    else:
        sys.exit("Usage: compare.py [observations.csv]")
