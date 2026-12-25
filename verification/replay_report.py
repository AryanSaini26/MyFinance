"""Run five paired trials on a disposable, migrated PostgreSQL database."""
import json
import os
import math
import re
import statistics
import subprocess
import sys
from pathlib import Path

PHASES = {"load": 10000, "correct": 2000, "replay": 2000}
ROOT = Path(__file__).resolve().parents[1]


def parse(log, order):
    rows = []
    pending = None
    for line in log.splitlines():
        if "samples_us workers=" in line:
            if pending is not None:
                raise ValueError("Missing verification")
            match = re.search(r"samples_us workers=(\d+) phase=(\w+) by_item=\[([0-9 ]+)\]", line)
            if not match:
                raise ValueError("Malformed samples")
            workers, phase, samples = match.groups()
            pending = (workers, phase, [int(n) for n in samples.split()])
        if "verified workers=" not in line:
            continue
        fields = dict(pair.split("=") for pair in line.split("verified ", 1)[1].split())
        if not pending or pending[:2] != (fields["workers"], fields["phase"]):
            raise ValueError("Unmatched observations")
        samples = pending[2]
        pending = None
        row = {k: (v if k == "phase" else float(v) if k in ("records_per_sec", "elapsed_ms")
                   else int(v)) for k, v in fields.items()}
        ranked = sorted(samples)
        if (len(samples) != 20 or ranked[0] <= 0 or row["mismatches"] != 0
                or row["records"] != PHASES[row["phase"]] or row["pool_waits"] < 0
                or (row["p50_us"], row["p95_us"]) != (ranked[9], ranked[18])
                or not row["elapsed_ms"] > 0 or not row["records_per_sec"] > 0
                or abs(row["elapsed_ms"] * row["records_per_sec"] / 1000 - row["records"]) > 1):
            raise ValueError("Inconsistent reconciliation or timing")
        rows.append(dict(row, item_us=samples))
    expected = [(w, phase) for w in order for phase in PHASES]
    if pending or [(r["workers"], r["phase"]) for r in rows] != expected:
        raise ValueError("Incomplete or unordered trial")
    return rows


def summarize(trials):
    lines = ["## PostgreSQL replay · five paired trials", "",
             "Median per phase. Item p95 is the median of five 20-item p95s. "
             "The provider is synthetic. Each trial alternates which worker count runs first.", "",
             "| Phase | Workers | Inputs/s | Wall ms | Item p95 ms | Mismatches |",
             "| --- | ---: | ---: | ---: | ---: | ---: |"]
    medians = []
    for phase in PHASES:
        for workers in (1, 4):
            rows = [r for trial in trials for r in trial
                    if r["phase"] == phase and r["workers"] == workers]
            if len(rows) != 5:
                raise ValueError("Expected five trials")
            m = {k: statistics.median(r[k] for r in rows)
                 for k in ("records_per_sec", "elapsed_ms", "p50_us", "p95_us", "pool_waits")}
            medians.append(dict(phase=phase, workers=workers, **m))
            lines.append(f"| {phase} | {workers} | {m['records_per_sec']:,.1f} | "
                         f"{m['elapsed_ms']:.2f} | {m['p95_us']/1000:.2f} | 0 |")
    return medians, "\n".join(lines) + "\n"


def observations(log, rows):
    # Queue and service arrays use the same stable item order, not sorted rank.
    records = [line.split("activity workers=", 1)[1] for line in log.splitlines()
               if "activity workers=" in line]
    if len(records) != len(rows):
        raise ValueError("Missing or duplicated activity trace")
    for record, row in zip(records, rows):
        head, sep, raw = record.partition(" queue_us=")
        if not sep or not re.fullmatch(r"\[[0-9 ]+\]", raw):
            raise ValueError("Invalid queue trace")
        tokens = ("workers=" + head).split()
        fields = dict(pair.split("=") for pair in tokens)
        if len(fields) != len(tokens) or (fields.pop("workers"), fields.pop("phase")) != (
                str(row["workers"]), row["phase"]):
            raise ValueError("Trace and phase must match")
        counts = {k: int(v) for k, v in fields.items()}
        bins = {"lock", "lw", "io", "other", "runnable"}
        if (set(counts) != bins | {"polls", "active", "pool_us"} or min(counts.values()) < 0
                or sum(counts[k] for k in bins) != counts["active"]
                or (counts["active"] and not counts["polls"])):
            raise ValueError("Inconsistent backend observations")
        waiting = [int(i) for i in raw[1:-1].split()]
        if len(waiting) != len(row["item_us"]):
            raise ValueError("Missing queue observations")
        end = [q + t for q, t in zip(waiting, row["item_us"])]
        if max(end) > math.ceil(1000 * row["elapsed_ms"]) + 5:
            raise ValueError("Impossible end-to-end latency")
        row.update(activity=counts, queue_us=waiting, queue_p95_us=sorted(waiting)[18],
                   completion_p95_us=sorted(end)[18])


def activity_table(trials):
    lines = ["## Queue and database observations", "",
             "Median p95 in ms over five batches. Pool wait is cumulative per batch. "
             "Backend columns are sampled counts across all trials, not time fractions.", "",
             "| Phase | Workers | Queue | Completion | Pool wait | Polls | Lock | LWLock | IO | Other | No wait event |",
             "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    for phase in PHASES:
        for workers in (1, 4):
            rows = [r for trial in trials for r in trial
                    if r["phase"] == phase and r["workers"] == workers]
            if len(rows) != 5:
                raise ValueError("Expected five pairs")
            med = [statistics.median(r[k] for r in rows) / 1000
                   for k in ("queue_p95_us", "completion_p95_us")]
            med.append(statistics.median(r["activity"]["pool_us"] for r in rows) / 1000)
            bins = [sum(r["activity"][key] for r in rows)
                    for key in ("polls", "lock", "lw", "io", "other", "runnable")]
            lines.append("| " + " | ".join([phase, str(workers), *(f"{v:.2f}" for v in med),
                                              *map(str, bins)]) + " |")
    return "\n".join(lines) + "\n"


def run(target):
    if not os.environ.get("TEST_DATABASE_URL") or os.environ.get("MYFINANCE_SCALE") != "1":
        sys.exit("Set MYFINANCE_SCALE=1 and TEST_DATABASE_URL for a disposable database")
    trials = []
    for i in range(5):
        order = [4, 1] if i % 2 else [1, 4]
        print(f"Trial {i + 1}, workers {order}", flush=True)
        result = subprocess.run(
            ["go", "test", "-count=1", "-v", "-run", "^TestSyncReplayWorkload$", "./internal/syncer"],
            cwd=ROOT / "services/sync", text=True, stdout=subprocess.PIPE,
            env={**os.environ, "MYFINANCE_FOUR_FIRST": str(i % 2)})
        print(result.stdout, flush=True)
        result.check_returncode()
        rows = parse(result.stdout, order)
        observations(result.stdout, rows)
        trials.append(rows)
    medians, markdown = summarize(trials)
    markdown += "\n" + activity_table(trials)
    print(markdown)
    Path(target).write_text(json.dumps(dict(commit=os.getenv("GITHUB_SHA"),
        run=os.getenv("GITHUB_RUN_ID"), trials=trials, medians=medians), indent=2) + "\n")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(markdown)


if __name__ == "__main__":
    run(sys.argv[1])
    if os.environ.get("GITHUB_ACTIONS") == "true":
        from restore import drill
        drill()
