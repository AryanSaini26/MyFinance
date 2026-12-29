# Can the club commit C$1,000?

[Open Club close](https://myfinance.aryansaini.dev/#reconcile/club) · [Open Order exposure](https://myfinance.aryansaini.dev/#reconcile/exposure)

Both tools run in the browser. Use invented practice records only. No login, bank connection, ledger upload, brokerage access or remote storage is needed. Opening a new file replaces the draft. Leaving the review clears it.

## Two officers, one payment

The posted C$1,120 balance already includes a C$80 debit. Two claims of C$80 each could explain it. Choose a reference for D1 and then withdraw it to see the original uncertainty return.

| What D1 paid | Still owed | Balance after claims | C$1,000 commitment |
| --- | --- | ---: | ---: |
| A | B | C$1,040 | C$40 left |
| B | A | C$1,040 | C$40 left |
| A claim, ID unknown | One unidentified claim | C$1,040 | C$40 left |
| Unrelated expense | A and B | C$960 | C$40 short |

A settled dollar amount can still leave an unresolved claimant. Open the records below the comparison to see the assignments and edit references. Each example describes one possible assignment. Other assignments can produce the same total. Intermediate amounts between two bounds may be impossible. The calculation cannot authorize a payment.

**Try a second event** opens an independent workshop with C$1,230 posted and C$330.50 in claims. P1 is a C$60 debit and P2 is C$180. The proposed commitment is C$1,010. P2's reference settles the question in either direction. P1's reference alone cannot.

**Save handoff** exports only input amounts, scope and normalized rows. Open the JSON in another tab to reconstruct the bounds independently. The file is editable and contains the row IDs and account code. Keep it private and verify its contents. The app recalculates every result and cannot authenticate a source or officer. Delete exported copies separately.

## Enter a fictional event

Choose **Edit records** and **Start fresh** to enter rows by hand. Alternatively, download the example and replace it with an unquoted UTF-8 CSV. Use a single CAD account. All debits must already be included in the posted balance. Include all obligations, even if some look settled.

```csv
kind,id,account,currency,date,amount,match
claim,A,Club,CAD,2027-04-04,80,
claim,B,Club,CAD,2027-04-05,80,
debit,D1,Club,CAD,2027-04-07,80,
```

- Use unique case-sensitive IDs for claims and debits. Use short fictional codes for the account and IDs. Start with a letter or digit, with up to 20 ASCII letters, digits, underscores or hyphens. ANY and NONE are reserved. Repeated identical rows with the same kind and ID count once. Conflicting rows stop the check.
- Dates must be valid calendar dates. Enter positive dollar amounts with up to nine digits and two decimal places. The posted balance may be negative. CSV and handoff files can contain up to 80 distinct rows and 32 KB.
- Leave match blank on a claim. A blank debit match means that payment may be unrelated. ANY requires a match to one eligible claim. NONE excludes it. A claim ID fixes the assignment. Only enter a reference when the record supports it.
- Editing rows resets the evidence setting. Confirm the balance, the commitment and the evidence before checking. Only a complete set of obligations with one payment per claim and no additional restrictions supports a decision. Mark incomplete or restricted funds, split payments and bundled payments for further review.

## Why the bounds are exact for this model

The [matcher](../verification/practice/public/myfinance/close-model.mjs) builds a bipartite graph. Edges require equal account, currency and integer cents, with a debit date on or after the claim date. An exact reference restricts its debit to that one edge. A debit cannot pay two claims. Two debits cannot pay one claim.

Every connected component has a single positive amount. Matching only the required debits gives the minimum settled amount. Each augmenting path from an unverified debit preserves all required matches and adds one payment at the component's rate. A maximum-cardinality matching in each component therefore also gives the maximum settled amount. Subtract the sum of unmatched claims from the posted balance in each case.

The next question compares two constrained reruns for each uncertain debit. Prefer questions whose answers settle the commitment decision, then larger combined reductions in the two ranges, then stable debit ID order. An individual claim is suggested only if pinning it still permits a complete matching of all required debits. This ranking does not estimate the probability of any outcome.

## Pending cancellation

A single buy order for 100 whole shares has 40 shares on record. Until the cancellation is final, 40 to 100 shares are possible. Confirm 35 cancelled and the order implies 65 shares. The exercise still has only 40 on record. Add an example execution of 25 shares to reconcile the difference, or withdraw the final update. These actions affect only the example.

The exercise assumes no prior holdings, corrections or other orders. A final cancellation amount accounts for all unfilled shares. A blank field means pending. An explicit zero is a final report. Contradictions block the calculation. The tool cannot predict execution, place a trade or update a saved paper position.

## Verification

From `verification/practice`, run `node scripts/test-close.mjs` and `python3 scripts/close-ui.py` with Playwright and Chromium installed. The model checks also run in `npm test` and the browser checks in `python3 scripts/dashboard-ui.py`. Set `CHROMIUM_PATH` for a local executable. Set `CLOSE_BROWSER` to firefox or webkit to use those Playwright engines.

The independent test enumerates every legal assignment in 6,400 small input sets and 500 seeded larger sets. It checks both witness assignments, possible reference choices, conditioned bounds, reversed input, repeated imports and conflict rejection. The paper check covers 10,415 order, execution and cancellation combinations through 30 shares. Browser journeys exercise manual rows, local CSV, handoff, wrong references, keyboard controls, mobile layouts and absence of review writes.

To compare with a spreadsheet, let one volunteer explain a fictional close and ask a second to reconstruct it without help. Switch tools and case order across pairs. Record elapsed time, errors and the first missing record requested. An independent return for another event is a separate observation. These are proposed checks with volunteers. Automated tests establish no adoption.
