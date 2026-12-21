"""Reconcile every paper fill with a Python Decimal ledger from the raw public file."""

import csv
import hashlib
import io
import json
import subprocess
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
PIN = "7b1bab3953bb5cdf47e84de1048ca04b0c991987"


def cents(price):
    return int((price * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def verify(raw):
    header = f"blob {len(raw)}\0".encode()
    if hashlib.sha1(header + raw).hexdigest() != PIN:
        raise ValueError("Unexpected Git blob. Use the pinned historical dataset.")
    rows = list(csv.reader(io.StringIO(raw.decode())))[1:]
    assert len(rows) == 506 and len({r[0] for r in rows}) == 506
    simple = "Date,Open,High,Low,Close\n" + "".join(",".join(r[:5]) + "\n" for r in rows)
    result = json.loads(subprocess.check_output(
        ["node", str(HERE / "replay.mjs")], input=simple.encode(), timeout=30
    ))
    cash, shares = 200_000_000, 0
    assert len(result) == 476
    for actual, row in zip(result, rows[30:], strict=True):
        side = "Buy" if shares == 0 else "Sell"
        rate = Decimal("1.0005" if shares == 0 else "0.9995")
        price = cents(Decimal(row[1]) * rate)
        cash += (price if shares else -price) - 100
        shares = 1 - shares
        equity = cash + shares * cents(Decimal(row[4]))
        expected = dict(day=row[0], side=side, price=price, cash=cash, shares=shares, equity=equity)
        if actual != expected:
            raise ValueError((actual, expected))
    print(json.dumps(dict(blob=PIN, sessions=len(rows), start=rows[0][0], end=rows[-1][0],
                          reconciled=len(result), final_cents=cash, mismatches=0)))


if __name__ == "__main__":
    verify(Path(sys.argv[1]).read_bytes())
