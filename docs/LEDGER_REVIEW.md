# Ledger review

[Check a purchase](https://myfinance.aryansaini.dev/#reconcile/bank) · [Replay an order](https://myfinance.aryansaini.dev/#reconcile/fills) · [Open the club exercise](https://myfinance.aryansaini.dev/#reconcile/portfolio) · [Download all 17 cases](../verification/review-cases.json)

All records are fictional. No account, market feed, trading permissions or private files are needed. Ledger review uses separate examples and never edits the budget or paper portfolio. See the [release boundary](RELEASE_BOUNDARY.md).

## For a student group

1. Open **Portfolio**. In May, the group starts with 10 shares at US$100, or C$1,300. A member deposits C$500. A two-for-one split leaves 20 shares, and a transfer moves all 20 from A to B. At US$49 and C$1.35 per US dollar, securities close at C$1,323.
2. Use **Replay** and advance through the records. Between the two transfer reports the value is pending. The final C$523 increase consists of the deposit and C$23 from investments. The opening US$1,000 exposure gained C$50 from exchange rates. The US$20 price decline cost C$27 at the closing rate.
3. Select **May · receipt missing**. A debit in A alone cannot establish that B received the shares. Mark **Need more evidence**, then **Save handoff**. Share that small JSON with a second reviewer.
4. In a fresh tab, the next reviewer chooses **Open handoff**. The app rebuilds the published case and checks its figures before showing the previous choice. **Add the receiving record** completes May. Make a decision, then **Continue to June**. June starts at the verified May close. A late US$8 dividend at A contributes C$10.56. Price movement adds C$26.40 and currency movement subtracts C$29.40. The ending value is C$1,830.56.
5. Compare explanations. Was a transfer mistaken for a loss? Did anyone count the deposit as a gain? The app records no participant identities or scores.

The handoff is a practice scenario and a reviewer choice, with no personal text. It accepts only unchanged files matching a known state of this exercise. This checks consistency, not authorship. Opening a handoff replaces the current choice for that meeting. Keep downloaded files separate from actual statements.

## For importer maintainers

Pick a case in **Purchases** or **Fills** and download its JSON. A source can deliver the same C$25 debit twice, deliver two distinct C$25 debits or rotate its identifiers. Change the example category or note, switch scenarios and inspect which labels survive a correction. Unresolved identifiers do not create a second posting. A manual choice remains attached to its evidence during this review. Replaying the stream retains that choice. Reloading or leaving the review clears it.

The paper exercise buys up to 100 whole shares with US$1,000 at a limit of US$10 and zero fees. The first delivery of A adds 25 shares. Replaying A leaves 25 shares, B adds another 25 and cancellation accounts for the remaining 50. Counting every report instead would produce 75 shares and US$250 cash. Try the third distinct execution, a late fill report, a missed message, a correction, conflicting IDs and a better fill price. Each review starts from its own opening snapshot and replays the chosen prefix. The cancellation reports only the quantity cancelled. A late report represents an earlier execution. This exercise models reporting and accounting, not broker queue priority, live matching or actual venue latency.

From `verification/practice`, use Node 24 or newer.

```sh
node scripts/review-case.mjs rotated > /tmp/rotated.json
node scripts/review-case.mjs --check /tmp/rotated.json
node scripts/review-case.mjs --all > /tmp/review-cases.json
node scripts/test-review-room.mjs
python3 scripts/review-room-ui.py
```

The browser test needs Playwright and Chromium. To use an installed Chromium, set `CHROMIUM_PATH` to its executable. The command-line checker accepts one synthetic fixture up to 100 events and 100 KB. Exit 0 means the status matched the fixture, including a deliberately unresolved or mismatched case. Exit 1 means a different status occurred. Exit 2 means the input was rejected. The checker is a developer test tool. Use the published fixture shape, never real records.

### Fixture contract

Every `myfinance.review.v1` case identifies a single fictional stream. Money is integer cents, quantities are whole shares, and the exchange rate is CAD cents per US dollar. The ordered `events` array is delivery order. `restart` marks a reconnect. `expected` is prepared independently of the reducer. `expectedReview` distinguishes a verified close, missing evidence and a mismatch. The expectation for an uncertain purchase may be null. `alternatives` lists possible reviewer decisions and cash outcomes.

- **Bank.** A provider adapter must scope to one account, supply stable source IDs or flag uncertainty, and identify explicit replacement references. The normalized importer does not infer identity from price or date. An unlinked conflict stays on hold. A correction keeps the original category and note.
- **Fills.** Each report carries one execution or cancellation identity. Corrections address an active execution by ID. A repeated report adds nothing. The reducer checks incremental cash and shares against a fresh sum of active executions, the final statement and the ordered quantity.
- **Portfolio.** One USD security, two account positions and separate CAD/USD cash. Pair transfer legs by reference and quantity. A missing leg blocks the combined valuation. FX attribution uses opening USD exposure. Price and income use the closing rate, with combined values rounded to the nearest CAD cent. There are no taxes, trade fees, short positions or claims about tax basis.

[Inspect the fixtures](../verification/practice/public/myfinance/review-cases.mjs) · [Review the reducers](../verification/practice/public/myfinance/review-engine.mjs) · [Read the tests](../verification/practice/scripts/test-review-room.mjs)
