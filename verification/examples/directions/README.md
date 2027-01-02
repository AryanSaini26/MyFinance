# Can two amounts agree in magnitude and disagree in direction?

Try this fictional CSV with the [statement checker](https://myfinance.aryansaini.dev/myfinance/#reconcile). Keep just the Date, Description and Amount columns for one file. Keep Date, Description, Debit and Credit for the other. The two versions differ by 20.00 despite showing the same digits.

```csv
Date,Description,Amount,Debit,Credit
2026-04-01,Demo,-10,,10
```

Run the comparison locally with Node 24. Place [SaveWise](https://github.com/EricJunior1/savewise-statement-importer/tree/8fa2eb29d3312f969e37d4c7fa80aae9b9135ae1) at the linked revision in a sibling directory named savewise. Run `npm ci --ignore-scripts` and `npm test` there, then run `node verification/examples/directions/check.mjs` from this MyFinance checkout.

Six examples compare SaveWise auto-detection with explicitly selecting the signed field. MyFinance rejects mixed headings even on rows where the amounts agree. In all twelve single-format controls the two parsers agree. This is a comparison on fictional inputs only. [Report a confusing result](https://github.com/AryanSaini26/MyFinance/issues/76) without attaching any account data.
