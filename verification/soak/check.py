"""Evaluate the two replay logs, even when the process crashed before reporting."""

import argparse
import json
import math
import re
from pathlib import Path

# Lab targets. Service time for steady syncs and scheduled-arrival latency
# for mixed traffic are different populations, and must never be pooled.
LIMITS = {"p99_us": 250_000, "queue_p99_us": 125_000, "recovery_s": 125}


def check(text, mode):
    mixed = mode in ("mixed", "short")
    marker = "MIXED" if mixed else "SUSTAINED"
    name = "TestMixedRecovery" if mixed else "TestSteadyReplay"
    logs = [s.split(marker + " ", 1)[1] for s in text.splitlines() if marker + " " in s]
    if (
        len(logs) != 1
        or text.count("--- PASS: " + name + " (") != 1
        or "--- FAIL:" in text
    ):
        raise ValueError("missing, duplicate or failed Go test")
    pairs = re.findall(r"(\w+)=([^\s]+)", logs[0])
    raw = dict(pairs)
    if len(pairs) != len(raw):
        raise ValueError("duplicate measurement")
    keys = ["elapsed_s", "rows", "p95_us", "p99_us"]
    keys += (
        [
            "accounts",
            "changes",
            "deliveries",
            "rate",
            "pending",
            "recovery_s",
            "queue_p99_us",
            "queue_max_us",
        ]
        if mixed
        else ["events", "outstanding"]
    )
    values = {}
    for k in keys:
        v = float(raw[k]) if k.endswith("_s") and not k.endswith("_us") else int(raw[k])
        if not math.isfinite(v) or v < 0:
            raise ValueError("invalid measurement")
        values[k] = v
    if values["p95_us"] > values["p99_us"]:
        raise ValueError("inconsistent percentiles")
    issues = []
    if mixed:
        count = 57600 if mode == "mixed" else 1200
        expected = dict(
            deliveries=count,
            rate=8,
            accounts=9,
            rows=count // 2 + 1,
            changes=count // 2 + 1,
            pending=0,
        )
        if values["queue_p99_us"] > values["queue_max_us"] or values["recovery_s"] <= 0:
            raise ValueError("invalid queue or lease measurement")
    else:
        count = 7200
        expected = dict(rows=3600, events=3600, outstanding=0)
        if raw["mode"] != mode:
            raise ValueError("incorrect steady replay mode")
        for k, expected_value in (("Completed", count), ("Errors", 0), ("Active", 0)):
            m = re.search(r"\b" + k + r":(\d+)\b", logs[0])
            if not m or int(m[1]) != expected_value:
                raise ValueError("missing or inconsistent pressure counters")
    minimum = {"mixed": 7200, "short": 150, "wall": 7200, "fast": 0}[mode]
    if values["elapsed_s"] < minimum:
        raise ValueError("incomplete run")
    for k, target in expected.items():
        if values[k] != target:
            issues.append(f"{k} expected {target}, saw {values[k]}")
    for k, limit in LIMITS.items():
        if k in values and values[k] > limit:
            issues.append(f"{k} exceeded {limit} at {values[k]}")
    return dict(mode=mode, arrivals=count, measurements=values, violations=issues)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("mode", choices=["mixed", "wall", "short", "fast"])
    cli.add_argument("log", type=Path)
    args = cli.parse_args()
    try:
        result = check(args.log.read_text(), args.mode)
    except (ValueError, KeyError) as err:
        cli.error(str(err))
    print(json.dumps(result, indent=2))
    raise SystemExit(int(bool(result["violations"])))
