"""An independent reference. Copy the ledger and sum all rows after every commit."""
import json
import random

def sample(seed):
    rng = random.Random(seed)
    state, events, totals = {}, [], []
    for rev in range(1, 101):
        state = state.copy()
        for row in sorted(rng.sample(range(18), rng.randint(1, 4))):
            old = state.get(row)
            new = dict(Canonical=str(row), Date=rng.choice(["2026-11-30"]*5+["2026-12-01"]),
                       Currency=rng.choice(["CAD"]*5+["USD"]), Cents=rng.randint(-8000, 1000),
                       Pending=rng.randrange(6)==0, Removed=rng.randrange(9)==0,
                       Category=rng.choice(["food"]*5+["transfer","other"]))
            if rng.randrange(12)==0:
                state.pop(row, None)
                new = None
            else:
                state[row] = new
            events.append(dict(Revision=rev, Row=str(row), Before=old, After=new))
        totals.append(-sum(x["Cents"] for x in state.values() if x["Date"]=="2026-11-30"
                           and x["Currency"]=="CAD" and x["Cents"]<0 and x["Category"]=="food"
                           and not (x["Pending"] or x["Removed"])))
    return dict(Events=events, Totals=totals)

for i in range(100):
    print(json.dumps(sample(i)))
