# Two ways a plausible total can hide an error

Run `node verification/examples/replay/check.mjs` from the repository root with Node 24. No installation, uploads or bank data. Both cases use the same parsers and comparisons as the guest app. These are fictional tests, with no writes to an account.

## Overlapping files

One fee is already present. Two identical debits appear in a second export. How many are new?

| Existing occurrences | Incoming occurrences | Unmatched incoming | Unmatched existing |
| ---: | ---: | ---: | ---: |
| 1 | 2 | 1 | 0 |
| 2 | 2 | 0 | 0 |
| 2 | 1 | 0 | 1 |

The script checks 81 count combinations and replays each after adding the unmatched incoming rows. The third row is a partial export. Keep the extra existing occurrence. An absence from a shorter period cannot establish a deletion.

This preview assumes one account and currency, identical descriptions, and a common coverage period. It compares posted dates and signed cents. Two independent partial files can each contain one genuinely different but indistinguishable fee. Without stronger evidence, let the reviewer decide. Do not automatically merge on these fields.

## A missing position disguised as cash

The account starts with six AAA and three BBB shares at $100 each, plus $100 cash. There are no trades. A partial feed omits BBB. Treating the entire residual as cash gives the same $1,000 total but overstates cash by $300. The check keeps BBB missing and reports the cash discrepancy separately. Replacing the close with complete positions and $100 posted cash resolves both while preserving the first review. Prices are a fixture assumption. The code reconciles quantities and cash independently.

[Try three fictional tasks](https://myfinance.aryansaini.dev/#study) or [report an unclear step](https://github.com/AryanSaini26/MyFinance/issues/76). Share no financial records.
