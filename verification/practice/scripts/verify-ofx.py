"""Cross-check local, public OFX fixtures and a deterministic volume fixture."""
import datetime
import io
import json
import subprocess
import sys
from pathlib import Path

from ofxparse import OfxParser

ROOT = Path(__file__).resolve().parents[1]
JS = """
import fs from 'node:fs'
import {parseStatement} from './public/myfinance/ofx.mjs'
console.log(JSON.stringify(parseStatement(fs.readFileSync(0, 'utf8')).entries.map(
  ({day, amount, unit})=>[day,amount,unit])))
"""


def verify(data):
    account = OfxParser.parse(io.BytesIO(data)).account
    expected = []
    for tx in account.statement.transactions:
        assert tx.amount * 100 == int(tx.amount * 100)
        expected.append([tx.date.date().isoformat(), int(tx.amount * 100),
                         account.statement.currency.upper()])
    actual = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", JS], cwd=ROOT, input=data))
    if actual != expected or not actual:
        raise ValueError("Date, amount, currency or occurrence order disagreed")
    return len(actual)


def generated():
    rows = []
    for i in range(4096):
        day = datetime.date(2022, 1, 1) + datetime.timedelta(days=i // 4)
        value = ("-" if i % 3 else "") + f"{i % 137}.{i % 100:02d}"
        rows.append(f"<STMTTRN><TRNTYPE>OTHER<DTPOSTED>{day:%Y%m%d}<TRNAMT>{value}<FITID>{i}</STMTTRN>")
    return ("OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:USASCII\n"
            "CHARSET:1252\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n"
            "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>CAD<BANKACCTFROM>"
            "<BANKID>123<ACCTID>fixture<ACCTTYPE>CHECKING</BANKACCTFROM>"
            "<BANKTRANLIST><DTSTART>20220101<DTEND>20250101" + "".join(rows)
            + "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>").encode()


if __name__ == "__main__":
    fixtures = Path(sys.argv[1]) / "tests/fixtures"
    files = [fixtures / "bank_medium.ofx", fixtures / "checking.ofx",
             Path(sys.argv[2]) / "tests/data/stmtrs.ofx"]
    print("Public fixture rows", sum(verify(path.read_bytes()) for path in files))
    print("Generated rows", verify(generated()))
