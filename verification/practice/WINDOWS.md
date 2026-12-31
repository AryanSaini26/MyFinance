# How many days should the ledger allow?

[Inspect a practice ledger](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates) · [Explore the public run](https://aryansaini.dev/validation/#myfinance) · [Source query](windows-source.json) · [Counts](windows.json)

Open **Compare all eight date windows** under the posting delay question. Each side contributes at most 5,000 postings of one currency. Every occurrence can match once. A pair is fixed if removing that specific pair reduces the maximum count. A wider tolerance can add alternatives to a pair that was previously fixed. These are possible matches by date and signed amount. They do not establish payee or transaction identity.

## What the data showed

I used the first 50,000 dates and amounts returned by the [Chicago payments query](../production/payments.py). This bounded sample is ordered by the original date string and amount. The second ledger is simulated. I removed every global row with index divisible by 101, starting at zero, and delayed the remaining dates by the global index modulo five. Ten independent batches of 5,000 rows keep the input within browser limits. No pairing crosses a batch boundary.

| Days | Paired | Fixed | Same-day pairs no longer fixed |
| ---: | ---: | ---: | ---: |
| 0 | 10,605 | 7,492 | 0 |
| 1 | 20,653 | 14,524 | 379 |
| 2 | 30,431 | 21,515 | 436 |
| 3 | 40,155 | 28,577 | 458 |
| 4 | 49,504 | 35,506 | 481 |
| 5 | 49,504 | 35,235 | 515 |
| 6 | 49,504 | 35,097 | 528 |
| 7 | 49,504 | 34,995 | 538 |

Widening from four days to seven added zero matches and reduced the fixed count by 511. Four days reflects the simulated delay rule. A different ledger needs its own comparison.

## Independent implementation check

The browser uses sorted date groups and residual graph components. I checked the results with [SciPy's maximum bipartite matching](https://docs.scipy.org/doc/scipy/reference/generated/scipy.sparse.csgraph.maximum_bipartite_matching.html) on individual occurrences. The verification script checks feasibility, distinct endpoints and maximum cardinality for each of 80 comparisons. It verifies each selected edge's fixed status. Isolated pairs are forced. For competing pairs it removes an edge and solves that amount group again, reusing the result only when the two endpoint dates and signed amount are identical. Swapping equal occurrences preserves graph structure. All checks passed, including 61,209 distinct edge deletion checks across the batches and windows. The verifier and browser run were executed by the project author. Neither the city nor an outside user reviewed this experiment.

Run from this directory with Python 3.12, Node 24, curl and uv. Keep the downloaded date and amount projection local. The live query changes. Compare normalized digests before comparing recorded values.

```sh
work=$(mktemp -d)
source_script="$PWD/../production/payments.py"
(cd "$work" && python3 "$source_script")
uv run --no-project --python 3.12 --with scipy==1.17.0 python scripts/verify-windows.py "$work/payments.csv" > "$work/result.json"
diff -u windows.json "$work/result.json"
node scripts/test-windows.mjs
```

To share an observation, select **Save counts only** in the practice tool. That file includes row totals and counts per window. The regular pairing export includes dates and amounts. Keep it private. [Report a rerun or mismatch](https://github.com/AryanSaini26/MyFinance/issues/new?template=reproduction.md) using only aggregate counts from fictional or public inputs.
