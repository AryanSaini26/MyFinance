"""Alternate two committed builds on the same hosted machine and database."""
import json
import os
import subprocess
from pathlib import Path

from replay_report import parse, summarize

trials = {"before": [], "prepared": []}
for trial in range(5):
    for name in (["prepared", "before"] if trial % 2 else ["before", "prepared"]):
        order = [4, 1] if trial % 2 else [1, 4]
        run = subprocess.run(
            [f"/tmp/{name}", "-test.v", "-test.run=^TestSyncReplayWorkload$"],
            cwd="services/sync/internal/syncer", text=True, stdout=subprocess.PIPE,
            env={**os.environ, "MYFINANCE_FOUR_FIRST": str(trial % 2)})
        print(name, trial, run.stdout, flush=True)
        run.check_returncode()
        trials[name].append(parse(run.stdout, order))
for name, records in trials.items():
    medians, report = summarize(records)
    print(name, report)
    print("PAIRED", name, json.dumps(medians))
Path("paired.json").write_text(json.dumps(trials, indent=2))
