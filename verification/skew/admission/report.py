"""Print the result tables from the public, per-run counts and quantiles."""
from pathlib import Path
import csv
from statistics import median
import sys

if not __debug__:
    raise SystemExit("run without optimization")
with (Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).with_name("pairs.csv")).open() as f:
    rows = list(csv.DictReader(f))
assert len(rows) == 48
grouped = {}
for row in rows:
    group = int(row["rate"]), int(row["replacement"]), row.pop("policy")
    run = {k: int(v) for k, v in row.items()}
    assert min(run.values()) >= 0
    assert run["offers"] == 2 * run["rate"] == run["timely"] + run["late"] + run["rejected"]
    assert sum(run[f"timely_{i}"] for i in range(12)) == run["timely"]
    assert (run["recovery_us"] >= 25000) == bool(run["replacement"])
    for i in range(12):
        assert run[f"timely_{i}"] <= run["offers"] // 16 * (5 if i == 11 else 1)
    runs = grouped.setdefault(group, {})
    assert run["seed"] not in runs
    runs[run["seed"]] = run

print("| Offers/s | Exit | Policy | Timely | Late | Rejected | Small % | Slow % | Hot % |")
print("|---:|---|---|---:|---:|---:|---:|---:|---:|")
tails, comparisons = [], []
for rate in (240, 960):
    for exit_flag in (0, 1):
        summary = []
        for policy in ("fifo", "cap"):
            runs = grouped[rate, exit_flag, policy]
            assert set(runs) == set(range(471, 477))
            def total(key):
                return sum(r[key] for r in runs.values())
            def ms(key):
                return f"{median(r[key] for r in runs.values()) / 1000:.3f}"
            timely = [total(f"timely_{i}") for i in range(12)]
            base = total("offers") / 16
            small = 100 * sum(timely[:3]) / (base * 3)
            line = f"| {rate} | {'yes' if exit_flag else 'no'} | {policy} |"
            print(line, total("timely"), "|", total("late"), "|", total("rejected"), "|",
                  f"{small:.1f} | {timely[4]*100/base:.1f} | {timely[11]*20/base:.1f} |")
            fields = ["p99_25_us", "p99_250_us", "p99_2500_us", "p99_10000_us", "pool_p95_us", "lag_p99_us", "recovery_us"]
            values = [ms(key) if key != "recovery_us" or exit_flag else "—" for key in fields]
            tails.append(line + " " + " | ".join(values) + " |")
            summary.append((small, total("timely"), timely, runs))
        a, b = summary
        for seed, left in a[3].items():
            right = b[3][seed]
            assert left["pair"] == right["pair"] and left["position"] + right["position"] == 1
        wins = sum(b[3][s]["timely"] > a[3][s]["timely"] for s in a[3])
        gain = (b[1] - a[1]) * 100 / (base * 16)
        worst = min((b[2][i] - a[2][i]) * 100 / base for i in range(11))
        ok = gain >= -1 if rate == 240 else (
            b[0] - a[0] >= 5 and gain >= 2 and worst >= -5 and b[2][11]*2 >= a[2][11]
        )
        comparisons.append((rate, exit_flag, wins, gain, ok))

print("\n| Offers/s | Exit | Policy | 25 | 250 | 2,500 | 10,000 | Pool p95 | Offer lag p99 | Recovery |")
print("|---:|---|---|---:|---:|---:|---:|---:|---:|---:|")
print(*tails, sep="\n")
print()
for rate, exit_flag, wins, gain, ok in comparisons:
    print(f"{rate}/s, exit {exit_flag}, cap timely delta {gain:+.1f} points, {wins}/6 wins, gate {'passed' if ok else 'failed'}.")
print("All criteria met." if all(r[-1] for r in comparisons) else "Keep FIFO under these criteria.")
