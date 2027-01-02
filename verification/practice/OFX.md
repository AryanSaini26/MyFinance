# Compare a practice OFX statement with a CSV

[Open the example](https://myfinance.aryansaini.dev/myfinance/#reconcile/ofx) and choose **OFX vs CSV**. Three entries lead to the same C$1,125 balance in both files. Two purchases have different amounts. Try changing the posting window. A wider window cannot fix an amount discrepancy.

Open one fictional or redacted statement and a second ledger. Both inputs stay in the browser. The importer extracts bank-local dates, signed cents and currency. OFX row numbers are transaction positions. Account scope stays in memory for the comparison. Enter balances separately. The tool does not post transactions.

This is a limited reader for a single bank or card statement using the uppercase OFX 1 SGML or OFX 2 XML field conventions. QFX files must use that same structure. Use a single CAD or USD balance, a bank ID for bank statements, an account ID and distinct FITIDs. Investment statements, correction instructions, foreign-exchange fields, fractional cents and multiple accounts are unsupported. This is not a general OFX validator. Check the record count and verify against the original statement.

When a bank ID is masked or a declared CSV bank field is blank, matching account numbers alone cannot confirm the account. Check both statements before confirming manually. Clear conflicting identifiers still prevent reconciliation. Card statements and CSV layouts without a bank field can still match each other by explicit account ID.

## External comparison

Run from this directory with Node 24, Git and uv. The script checks posting date, signed amount, currency and order against ofxparse 0.21. It reads three public test files from two projects and generates a separate 4,096-row stress fixture. The eight public rows and all generated rows agreed. These are practice inputs, with no evidence of adoption by banks or account holders.

```sh
git clone https://github.com/jseutter/ofxparse.git /tmp/sample-ofxparse
git -C /tmp/sample-ofxparse checkout 25aa80072be71da9f4ea0924ae1d1aaea2d5820c
git clone https://github.com/csingley/ofxtools.git /tmp/sample-ofxtools
git -C /tmp/sample-ofxtools checkout 7bede081ed5dd3da0696b168b2b6568ea1777655
uv run --no-project --python 3.12 --with ofxparse==0.21 python scripts/verify-ofx.py /tmp/sample-ofxparse /tmp/sample-ofxtools
node scripts/test-ofx.mjs
```

The fixtures are bank_medium.ofx and checking.ofx from ofxparse and stmtrs.ofx from ofxtools. The parser comparison covers those exact inputs. Timestamps near midnight may use different calendar days when another system converts to UTC.
