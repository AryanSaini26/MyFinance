"""A bounded projection of Chicago's public payment ledger. No names or identifiers."""
import csv
import hashlib
import io
import json
import subprocess
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

url = "https://data.cityofchicago.org/resource/s4vu-giwb.csv?" + urlencode({
    "$select": "check_date,amount",
    "$where": "check_date like '%/%/%' and amount is not null",
    "$order": "check_date DESC,amount DESC",
    "$limit": 50000,
})
raw = subprocess.check_output(["curl","-fsSL","--retry","4","--max-time","120",url])
rows = []
for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
    when = datetime.strptime(row["check_date"].strip(), "%m/%d/%Y").date()
    amount = Decimal(row["amount"])
    if not amount.is_finite() or amount != amount.quantize(Decimal(".01")):
        raise ValueError("Payment outside the cents contract")
    # PostgreSQL normalizes negative zero, so give both ends the same spelling.
    rows.append((when.isoformat(), format(amount or Decimal(0), ".2f")))
if not 1000 <= len(rows) <= 50000:
    raise ValueError(f"Unexpected payment count {len(rows)}")
normalized = Path("payments.csv")
with normalized.open("w", encoding="utf-8", newline="") as out:
    csv.writer(out).writerows(rows)
# Keep both fingerprints. The raw download and the two-column ISO export
# have different encodings, date formats and headers.
meta = dict(source=url,sha256=hashlib.sha256(raw).hexdigest(),rows=len(rows),
            normalized_sha256=hashlib.sha256(normalized.read_bytes()).hexdigest(),
            first=min(rows)[0],last=max(rows)[0],days=len({r[0] for r in rows}),
            net_cents=int(sum(Decimal(r[1]) for r in rows)*100))
print("SOURCE",json.dumps(meta))
Path("source.json").write_text(json.dumps(meta,indent=2))
