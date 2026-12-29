# Check one brokerage month

[Open the fictional case](https://myfinance.aryansaini.dev/myfinance/committee/month/). RAIL opens with 20 units, has no movements and closes with 18. Select **Try corrected holdings** to compare against a replacement close with 20 units. **Add late dividend** raises expected USD cash by US$6.40. Only that balance reopens. **Update cash balance** resolves it. Use the date selector to inspect any version.

## Prepare the files

Adapt your broker's data to three UTF-8 CSVs for one long-only account. Use the same account alias, ledger date convention, currency and security symbols in every file. Remove unrelated columns before saving a review. The templates are examples of this app's format. Native broker reports and spreadsheets may require manual conversion.

| CSV template | What to supply |
| --- | --- |
| [Opening](../verification/practice/public/myfinance/committee/month/opening.csv) | Previous calendar month end. One row per symbol and currency, plus a separate row with a blank symbol for each reported cash balance. |
| [Activity](../verification/practice/public/myfinance/committee/month/activity.csv) | All posted movements after opening through closing, inclusive of closing day. Use transaction_date or effective_date. |
| [Closing](../verification/practice/public/myfinance/committee/month/closing.csv) | Independent month-end snapshot in the opening format. Enter zero for a closed position only when explicitly confirmed. |

Use ISO dates such as 2026-10-31, positive units and signed net cash with no currency signs or thousands separators. The check uses integer arithmetic with up to eight decimals for units and two for cash. CAD and USD remain separate.

- For a Trade use BUY with negative cash or SELL with positive cash, including fees once.
- TransferIn and TransferOut use a symbol, positive units and zero cash for shares. For cash transfers omit symbol and units and sign the net cash.
- Cash rows may also use Deposit, Withdrawal, Dividend, Fee, Interest, Tax or FxExchange. Supply each currency leg of an exchange separately.
- In a verified quiet month provide a single NoActivity row with the closing date, account alias, currency and zero cash.

A missing snapshot row remains unknown. Repeated activity stays in the totals and is flagged for review. Unsupported movements, conflicting snapshots or malformed fields stop the comparison and keep the prior review. Pending orders, splits, short positions, corporate actions, tax and transfer ownership require separate review. Zero differences can conceal offsetting errors.

## Continue privately

**Correct month** compares replacement activity and closing files with the latest version using its original opening. **Next month** carries forward the latest closing file. Unresolved earlier items remain listed separately. Keep a copy before advancing if you may need to revise that earlier month. Each file can contain up to 5,000 rows and 512 KB. Reviews are limited to 500 items per month and 24 versions or 4 MB.

**Save review** writes a local JSON file with the complete original CSV contents, including extra columns. Store it privately. **Open review** rebuilds the figures from those sources. This does not authenticate a file or verify the broker. **Redacted report** omits symbols, account IDs and source text. It retains dates, amounts, quantities and row numbers, which may still identify a transaction. The page has no automatic saving or server upload.

For a transfer with two statements, [compare transfer history](https://myfinance.aryansaini.dev/myfinance/committee/history/). The sample fixes the balance date at October 9 while later evidence links then reclassifies a credit. Up to three exact-amount or two-part candidates are shown for unresolved transfers. An amount alone never confirms identity.

## Verify locally

From verification/practice with Node 24, Python Playwright and Chromium installed, run the following commands.

```sh
npm test
python3 scripts/month-ui.py
python3 scripts/allocation-ui.py
```

The browser test blocks requests after the static page loads, imports fixture files, verifies a failed correction preserves the current review and checks both download formats and the saved review round trip.
