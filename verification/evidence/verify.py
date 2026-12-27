"""Recompute paired PostgreSQL replay measurements without a database or network."""
import argparse
import hashlib
import json
import math
from pathlib import Path
from statistics import median

HERE = Path(__file__).resolve().parent
CAPTURE = "382925c79e2861e9408be412d9e99cc3c0b2cb7a18efff7569ba385a30894d5a"
PHASES = {"load": 10000, "correct": 2000, "replay": 2000}


def source_digest(root):
    files = [root / name for name in (
        "verification/replay_report.py", "scripts/migrate.ts", "apps/web/src/lib/db.ts"
    )]
    for folder in ("services/sync", "database"):
        files.extend(p for p in (root / folder).rglob("*") if p.is_file())
    result = hashlib.sha256()
    for path in sorted(files, key=lambda p: p.relative_to(root).as_posix()):
        result.update(path.relative_to(root).as_posix().encode() + b"\0")
        result.update(hashlib.sha256(path.read_bytes()).digest())
    return result.hexdigest()


def batch(row):
    queue, sync = row["queue_us"], row["item_us"]
    for times, minimum in ((queue, 0), (sync, 1)):
        if len(times) != 20 or any(type(v) is not int or v < minimum for v in times):
            raise ValueError("Expected 20 per-feed microsecond observations")
    completion = [q + s for q, s in zip(queue, sync)]
    # The Go test rounds wall time to hundredths of a millisecond.
    if max(completion) > math.ceil(row["elapsed_ms"] * 1000) + 5:
        raise ValueError("Completion exceeds batch duration")
    return tuple(sorted(values)[18] for values in (queue, sync, completion))


def summarize(trials):
    if len(trials) != 5:
        raise ValueError("Expected five pairs")
    samples = {(phase, count): [] for phase in PHASES for count in (1, 4)}
    for i, trial in enumerate(trials):
        order = (4, 1) if i % 2 else (1, 4)
        expected = [(p, w, PHASES[p], 0) for w in order for p in PHASES]
        actual = [(r["phase"], r["workers"], r["records"], r["mismatches"]) for r in trial]
        if actual != expected:
            raise ValueError(f"Trial {i+1} failed order, count or reconciliation checks")
        for row in trial:
            samples[row["phase"], row["workers"]].append(batch(row))

    for one, four in zip(samples["load", 1], samples["load", 4]):
        if not (four[0] < one[0] and four[1] > one[1] and four[2] < one[2]):
            raise ValueError("The reported tradeoff did not hold in all five pairs")
    lines = []
    for (phase, workers), batches in samples.items():
        times = " | ".join(f"{median(values)/1000:,.3f}" for values in zip(*batches))
        lines.append(f"| {phase} | {workers} | {times} |")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="Clean checkout of the measured revision")
    args = parser.parse_args()
    raw = (HERE / "replay.json").read_text(encoding="utf-8")
    data = json.loads(raw)
    table = summarize(data["trials"])
    if hashlib.sha256(raw.encode()).hexdigest() != CAPTURE:
        raise SystemExit("The archived capture changed")
    if table not in (HERE / "README.md").read_text(encoding="utf-8"):
        raise SystemExit("Published medians disagree with the capture")
    if args.source:
        if source_digest(args.source) != data["source_sha256"]:
            raise SystemExit("Source differs from the measured snapshot")
        print("Source matches", data["revision"])
    print("Median p95 in ms | phase | workers | queue | sync | completion |")
    print(table)


if __name__ == "__main__":
    main()
