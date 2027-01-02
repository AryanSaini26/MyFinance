# Can you tell whether these files belong together?

Two fictional exports have the same payments. No bank login or personal files are needed.

1. Download [statement.csv](statement.csv) and [ledger.csv](ledger.csv) using the download button on each file.
2. Open the [statement checker](https://myfinance.aryansaini.dev/myfinance/#reconcile) in a signed-out tab. Choose **Open CSV or OFX** and select statement.csv. Use CAD with opening balance 100 and closing balance 127.50.
3. Expand **Compare with a second CSV or OFX** and open ledger.csv. Stop before confirming anything. What else would you want to know?

[Leave an optional public comment](https://github.com/AryanSaini26/MyFinance/issues/76). A label you would change or a step you found confusing is enough. Please omit files, amounts, names, bank details and screenshots.

<details>
<summary>Check your interpretation after trying the task</summary>

The bank IDs are obscured. Matching postings and the same account number do not establish that both exports came from one institution. The checker should stop for confirmation. These fictional records give no grounds to confirm.

</details>

## Reproduce the checks

Run `node verification/examples/masked/check.mjs` from the project root with Node 24. The separate Galene comparison uses its public fixtures, a temporary SQLite database and a pinned Galene source revision. It exercises two parsers and account-scoped retries. The bank fixture contains an invalid date by design. The test compares how each reader handles it, then substitutes a valid date for the row comparison. See the [workflow](../../../.github/workflows/statement-interop.yml). These are project-run checks and do not count as participant reports.
