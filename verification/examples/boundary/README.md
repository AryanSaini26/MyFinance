# Which row should be selected at the batch boundary?

Use [statement.csv](statement.csv) and [ledger.csv](ledger.csv) in the [guest comparison](https://myfinance.aryansaini.dev/myfinance/#reconcile) or run `node verification/examples/boundary/check.mjs` from the repository root. Use only the two fictional CAD files. They represent the same example account and period. No credentials are needed. Use a three-day posting window.

Open the statement first. Choose **Compare with a second CSV or OFX** and load the ledger. The samples deliberately omit account IDs. Choose **Same account and dates** for these fictional files only, then expand **Could a posting delay explain the difference?**. Set **Maximum date difference** to three days. Check statement lines 51 and 52, then switch to ledger line 51.

The first 49 amounts are unique. Statement records 50 and 51 are each −12.50 on December 10 and 12. Both fit the single −12.50 posting on December 11. The CSV header adds one to each displayed line number.

| Preview | Fixed pairs | Unresolved statement records |
| --- | ---: | --- |
| First 50 records only | 50 | None |
| Complete statement | 49 | 50 and 51 |

There are 50 pairs in either maximum matching, but the last pairing is a choice. Looking at just the first 50 makes that choice look certain. Work out competing candidates on the complete input before splitting selected items into batches. Recheck eligibility before applying each batch. This read-only exercise never writes to a ledger.

Would you leave both lines open or show a tentative choice? [Share the step that was confusing](https://github.com/AryanSaini26/MyFinance/issues/76) without sharing personal data, files or screenshots.
