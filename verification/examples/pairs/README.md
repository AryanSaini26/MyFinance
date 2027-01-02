# Which of three identical purchases can move?

[Open Posting delays](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates). In the date window, inspect statement line 5 (May 7). Change the tolerance from two to four days.

Both files contain three C$25 debits at a fictional merchant. The statement has May 4, 5 and 7. The ledger has May 5, 6 and 9. At two days, May 7 could be close to all three entries, but only May 7 can cover May 9. At four days May 5 can also cover May 9. All three alternatives for May 7 now allow a complete pairing. This says nothing about whether all purchases actually correspond.

The test exercises the Actual Bench matcher and MyFinance on the same amount bucket, without connecting to a budget. Bench shows individual candidates for review. MyFinance asks which partners remain possible if we match as many rows as possible. The latter assumption can be wrong when either file is incomplete. Never use this as permission to post, delete or automatically pair entries.

To repeat, place a checkout of x-rous/actual-bench at e818c3935f3c2655504d31d1df6305c609e7de9e in a sibling directory named ab. From the MyFinance root run

```sh
npx --yes esbuild@0.27.4 verification/examples/pairs/bench.ts --bundle --platform=node --outfile=pairs.cjs
node pairs.cjs
```

[Would the extra information change your choice?](https://github.com/AryanSaini26/MyFinance/issues/76) A word about the fictional example is enough. GitHub replies are public. No bank data, files or screenshots please.
