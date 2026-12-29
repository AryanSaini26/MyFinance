# One meeting, one reserve

[Open the paper committee](https://myfinance.aryansaini.dev/myfinance/committee/) · [Review a brokerage CSV](https://myfinance.aryansaini.dev/myfinance/committee/imports/)

## Facilitate a five-minute vote

1. Use the example, or enter two to six fictional pitches with requests and period returns in **Edit case**. Set the reserve and what it earns over that same period. Choose a rule before starting. The editor and downloaded case include the outcomes.
2. Vote alone or choose **Host room**. Share only the invitation link. An open room shows pitch names, amounts and vote totals. Its API omits the returns until close. The facilitator can submit a ballot or wait for others. A pitch passes when more than half of ballots say yes. A tie fails.
3. Close the vote in the host tab. Compare the chosen rule with the alternatives and ask which assumptions drove the difference. Save a decision to replay it later. **New vote** makes a separate solo ballot. Choose **Host room** again to start a new group round.

For the example both pitches pass. Funding each in full would exceed the reserve by C$3,000. Under that rule the committee needs a fresh vote. The other rules permit partial funding.

| Rule | Northline Rail (+10%) | Harbour Energy (+6%) | Ending value | Difference vs. holding (+8%) |
| --- | ---: | ---: | ---: | ---: |
| Rail first | C$7,000 | C$3,000 | C$10,880 | +C$80 |
| Proportional | C$5,384.62 | C$4,615.38 | C$10,815.38 | +C$15.38 |
| Energy first | C$4,000 | C$6,000 | C$10,760 | −C$40 |

Every dollar moved from Energy to Rail adds four cents in this exercise. A C$5,000 split ties the reserve. Unallocated balances earn the reserve return. No borrowing, fees, taxes, distributions, live quotes or real orders enter the calculation.

## Calculation and replay

The [model](../verification/practice/public/myfinance/committee/model.mjs) uses integer cents and basis points. Proportional funding assigns whole cents by exact division, then distributes leftover cents by largest remainder with the original listing as the tie-breaker. It rounds the combined ending value once, half up. Comparison enumerates all agenda orders, at most 720. Its range describes these orders with the same votes and fictional returns.

The portable JSON format is `myfinance.committee.v1`. It includes a validated draft and optionally the closing time and aggregate votes. The importer recomputes the outcome and drops extra fields. A file can be edited and does not authenticate a meeting. Keep it private if the title or names could identify people. Saved files omit invitation links, room IDs and keys. A refresh clears unsaved local decisions.

## Shared room boundary

The application sends requests to the same origin at `POST /api/committee`. SQLite backs the [room handler](../verification/practice/worker/committee.js) using the [D1 migration](../verification/practice/drizzle/0006_paper_committee.sql). A static preview without this handler supports solo practice and file replay. The browser pauses polling in hidden tabs and after closing.

- Use fictional cases. Anyone holding the invitation can see the agenda, totals and final result. Keep the host tab open. Its session storage contains a separate key required to close. Losing that key leaves the room without a facilitator.
- Each tab key can submit once. Separate keys can vote separately. This informal exercise has no participant identity checks. Anyone with the link can infer individual votes in small groups.
- The service permits 100 ballots per room. A guarded update accepts a vote only when the room is open and the voter key is new. Resending the same ballot returns the current state. A different ballot with the same key, or a new ballot after close, cannot change the tally.
- The service stores the fictional case, ballots under scoped key digests, a host key digest and timestamps. Access expires after 24 hours. Later creates remove expired rows in batches. The expiry is an access deadline, independent of physical deletion.

## Brokerage review

Use the four-row example, choose **Swap credits** and compare the two rates. Row order now implies 2.7500 and 0.6875 CAD per US dollar. Both descriptions still support 1.3750. Hide them to see why the totals alone cannot settle the pairing.

For a fully fictional reproduction, choose [statement A](../verification/practice/public/myfinance/committee/imports/statement-a.csv) and [statement B](../verification/practice/public/myfinance/committee/imports/statement-b.csv) together. Four rows repeat exactly despite the different order. A9 and B6 describe a C$7.50 fee differently. Only a separate confirmation or account reference could settle that case. The two trades on A3 and A4 happened one second apart.

Open one or two UTF-8 CSVs together. Activity dates, amounts, currency and type columns are required. See **Which CSVs work?** for aliases and limits. A2 means the record starting at line 2 in file A. The checker compares parsed fields, identifies cross-file similarities and preserves repeated lines. It never deletes an entry or modifies a portfolio. A refund, a second genuine trade and an import repeat can look alike. Review original confirmations before changing anything.

Conversion evidence requires a unique debit and credit within a file, account and timestamp. Both descriptions must name the same two amounts and currencies, and the entries must agree with them. A manual choice resolves an otherwise ambiguous two-by-two group only for this review. The page keeps account identifiers and raw descriptions out of the displayed report. Closing, clearing or refreshing discards local entries.

[Wealthsimple activity statements](https://help.wealthsimple.com/hc/en-ca/articles/35654428540571-Request-a-custom-statement) · [Wealthfolio export fields](https://wealthfolio.app/docs/guide/data-export/)

## Verify locally

From `verification/practice`, use Node 24 and Python with Playwright Chromium installed. The browser test intercepts requests and exercises the worker with a temporary SQLite database.

```sh
npm ci
npm test
python3 scripts/committee-ui.py
```

Optional `CHROMIUM_PATH` selects an installed browser. Tests cover vote validation, simultaneous retries and closure, cent conservation, all 720 six-pitch priorities, portable replay, nested CSV quotes, 24 four-row permutations, local file privacy and separate host and voter contexts. In the synthetic four-row example, matching by position gives the wrong pairs for 12 of 24 permutations. This result describes the fixture alone.
