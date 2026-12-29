# Decision replay

Start in [MyFinance](https://myfinance.aryansaini.dev/#decisions), or choose **More → Decision replay**. Examples are fictional. Estimates use the amounts you supply. They do not buy a pass, contact a bank, apply for credit or send an order.

## Does the monthly pass cover the return?

A passenger takes 22 weekday round trips in October 2026. Each morning begins on Brampton Transit and each evening begins on the TTC, outside the morning transfer window. The same PRESTO card is used for all eligible transfers within two hours. The table compares a single adult rider’s full month in CAD.

| Option | Brampton | TTC | Total |
| --- | ---: | ---: | ---: |
| Stored value | 22 × $3.55 | 22 × $3.30 | $150.70 |
| Brampton monthly | $148.50 | 22 × $3.30 | $221.10 |
| Contactless debit or credit | 22 × $4.75 | 22 × $3.30 | $177.10 |

The Brampton pass replaces $78.10 of fares. The return still costs $72.60. To compare only local trips, change **First ride back** to Brampton. For one-way shifts, set the unused direction to **No trip**. The two starts are the same on each selected day. Turn off a day by selecting it again.

Choose **Local · 6 / 6 / 5 / 5** for four Monday–Sunday weeks in June 2026. With two local trips per day, $148.50 for the month beats a $150 combination of two weekly passes and 20 individual fares. Move Friday June 26 to Saturday June 20. The new 6 / 6 / 6 / 4 schedule costs $146.90 with three weekly passes and eight individual fares. The trip count stayed fixed.

### Rules and dates

- [Brampton rates](https://www.brampton.ca/EN/residents/transit/Fares/Pages/TransitFares.aspx) and [February 9, 2026 changes](https://www.brampton.ca/EN/City-Hall/News/Pages/Service-and-Information-Update.aspx/652). Only Brampton starts paid from PRESTO balance count toward the weekly limit of 12. Compare that capped amount each Monday–Sunday to a $39.50 pass. Sum the cheaper choices and add unchanged TTC charges, then compare the total against the monthly pass and both full-month pay-per-ride options. If no weekly pass lowers the cost, stored value already represents the best weekly mix.
- [Brampton transfers](https://www.brampton.ca/EN/residents/transit/Fares/Pages/PRESTO.aspx) and [One Fare eligibility](https://www.prestocard.ca/en/learn/one-fare-transfer). The first boarding determines the paid start. Free transfers earn no second credit. The two journeys are more than two hours apart. Use the same payment credential for the full month. Bank-card fares and switching to an existing PRESTO card are separate full-month alternatives.
- [TTC adult fares](https://www.ttc.ca/riding-the-ttc/Updates/Pay-your-fare-with-your-debit-or-credit-card) and [monthly capping](https://www.ttc.ca/Fares-and-passes/Fares-types-and-discounts). Limit paid TTC starts to 47 per calendar month beginning September 2026. Earlier months use uncapped single fares. The calculation compares Brampton passes only.
- Snapshot checked December 29, 2026. March 2026 is the first full supported month. Later projections assume rates stay fixed. Check current prices, eligibility and pass sales dates before acting. The calculation assumes pass purchases in time, no other journeys in adjacent partial weeks, no GO, discounts, special TTC passes, card cost, cash or bank fees. It does not model mixed payment credentials, variable directions by day or midmonth switching.

## Keep a plan and check it later

1. Pick the option you intend to use. **Keep plan** takes a snapshot in tab memory. Revisit another comparison and return, or change the draft without changing that snapshot. **Replace plan** discards the previous review.
2. For another visit, select **Download plan**. Open that JSON file under the same comparison type. Files contain the chosen option and validated input fields, including travel dates. They omit statements, identifiers and derived totals. Reload, sign-in changes and sign-out clear tab plans. Treat downloaded schedules as private.
3. Select **Open bank CSV**, a loaded budget month with expenses, **Try sample postings** or **Enter one posting by hand**. Each new source replaces the prior rows. Leaving the page or replacing a plan clears the statement comparison.
4. Mark rows **Include**, **Exclude** or **Unsure**. Posting dates stay fixed. Add optional service dates for delayed postings. A service date outside the transit month requires review. The possible total ranges from confirmed costs minus every unresolved credit to confirmed costs plus every unresolved charge. A fully classified set compares the included sum against the selected plan.

The bank parser accepts one account, up to 500 KB and 200 nonzero posted CAD rows after excluding pending, USD and zero entries. It supports the existing RBC and Wealthsimple Cash layouts and a simple CSV with a negative amount for charges. Dates are posting dates. Here is a synthetic example payable for October.

```csv
Date,Amount,Currency
2026-10-31,-78.10,CAD
2026-11-01,-72.60,CAD
```

The range only describes the supplied records. Check duplicate postings and incomplete statements manually. A PRESTO reload can fund another month. Use a fare or pass receipt before attributing it. Prepare split rows locally if a group spans plans. The comparison does not infer locations, reconstruct individual taps or change the ledger. Processing stays in the browser. A file replacement clears the previous preview immediately and a delayed file read cannot repopulate it.

## Other comparisons

- [Subscriptions](https://myfinance.aryansaini.dev/#decisions/subscriptions) compares a prepaid year against a once-only start fee plus 1–12 months of payments. The first cheaper month uses strict inequality, so a tie earns no savings.
- [Cards](https://myfinance.aryansaini.dev/#decisions/cards) compares annual cash back on eligible purchases net of the annual fee. Only the paid card has a spend cap. No interest, bonuses, extra redemption conditions or additional rewards above the cap. Reconcile fees and credited rewards only. A negative cost means a net credit.
- [Broker costs](https://myfinance.aryansaini.dev/#decisions/investing) compares first-year and ongoing costs under identical balance, order count and CAD conversion volume assumptions. Percentages apply to the annual average balance or the total CAD amount converted. Each percentage fee or reward rounds once to the nearest cent, half up. Figures exclude performance, taxes, promotions and minimums. Use charged fees for actuals, excluding principal.
- [Brokerage transfers](https://myfinance.aryansaini.dev/#decisions/transfers) supports one or two normalized CSVs using the downloadable template. Buy a whole lot in CAD, move that lot across currency accounts and sell the USD lot. Supply net amounts after fees. Use aliases for entries, statements, lots and assets. The two matching journal entries can carry a shared reference. Inspect both sides of ambiguous cases and confirm pairs before comparing proceeds with a quoted USD-per-CAD alternative. Reversal of file order and exact duplicate rows do not create trades. This is a narrow template for fully journalled lots. It does not recognize a broker’s proprietary statement or partial-lot transfers. Review any synthetic export before sharing it because relationships and order survive substitution.
- [Paper alternatives](https://myfinance.aryansaini.dev/#decisions/replay) uses the completed steps in the [investment replay](https://myfinance.aryansaini.dev/#replay), or an explicitly fictional six-decision example. Compare buy and hold, cash, the 21-day trend rule and a single changed target at every decision. All reruns stop at the same completed step. The original position earns the move to the next close before any position change and fee. Later targets remain fixed. A different fee affects this analysis only. These hindsight comparisons do not reconstruct hypothetical broker orders from account statements.

## Reproduce the checks

From `verification/practice` with Node 24 and the repository’s Playwright Python dependency installed, run the following commands.

```sh
npm ci --ignore-scripts
npm test
python scripts/decisions-ui.py
python scripts/transfer-ui.py
```

[Model tests](../verification/practice/scripts/test-decisions.mjs) enumerate 84 distributions of 22 travel days across four weeks, each with 16 weekly purchase combinations. Monthly wins 50 times against stored value alone and six times after including weekly passes. These cases carry equal weight for testing and do not estimate rider behavior. Paper checks cover 504 combinations of completed decision sequences and fee settings with and without future price rows. [Transfer tests](../verification/practice/scripts/test-transfer-match.mjs) exercise cross-month order, incomplete and conflicting movements, duplicate rows, synthetic output and a 700-pair fixture. Browser journeys cover plan files, replacement races, charge attribution, replay continuity, privacy and reflow.
