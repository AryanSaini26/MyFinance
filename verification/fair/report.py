"""Check complete pairs and print measured policy trade-offs."""
import csv
import sys
from pathlib import Path
from statistics import median

with (Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name("results.csv")).open() as f:
    rows=list(csv.DictReader(f))
by_key={(int(r["hot"]),int(r["trial"]),r["fair"]):r for r in rows}
assert len(by_key)==len(rows)==24
for hot in (0,50,75,95):
    for policy in ("false","true"):
        group=[by_key[hot,t,policy] for t in range(3)]
        assert all(int(r["unaffected"])==(319 if not hot else 320*(100-hot)//100) for r in group)
        print(hot,policy,{field:median(float(r[field]) for r in group)
                          for field in ("p95_us","p99_us","global99_us","per_sec","db_tx")})
for policy in ("false","true"):
    print("busy retries",policy,sum(int(r["retries"]) for r in rows if r["fair"]==policy))
