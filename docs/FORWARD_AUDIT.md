# When the evidence runs out

## Does the winner repeat?

[Try the sample](https://myfinance.aryansaini.dev/myfinance/committee/pitch/?study=forward). Inspect one day. Move back one day or change the lookback to see what the rule knew at the time.

The two hypothetical exits enter long at the hourly open. At 10 bp spacing A takes a 20 bp gain or 10 bp loss and B takes a 10 bp gain or 20 bp loss. Both otherwise exit at the hour close. The existing minute-bar solver bounds the **difference** on shared price paths. It only assigns a daily winner when the sign holds throughout that range. One basis point is 0.01%.

For each quarter, wait 3, 7 or 14 days before making a pick. A strict majority of the preceding calendar days must agree. Never use the target day's outcome to make its pick. Ties and unresolved days count against the majority. Score a prediction only if there is a pick and a definite winner. Use the identical dates for both constant baselines.

In the seven-day, 10 bp example there are 166 eligible days, 44 skips, 14 unclear outcomes after a pick and 108 comparisons. The rolling rule gets 56 correct, always A gets 63 and always B gets 45. The nine settings share data. Days overlap, no independent holdout is claimed, and choosing the best setting after seeing the results risks overfitting. These are counts of winners. They say nothing about net profit. Trades assume threshold fills with no fees, latency, slippage or depth limits. This is a historical simulation with no broker connection.

For local data, use 4 to 31 consecutive complete UTC days with one row per minute in the format below. The first line after the header illustrates one minute. Processing stays in the tab. Downloaded JSON includes the selected parameters, dates, labels and picks.

```csv
time,open,high,low,close
2026-01-01T00:00:00Z,100,101,99,100
```

To rebuild, download the six BTCUSDT-1m-YYYY-MM.zip files for January through March in 2025 and 2026 from the [Binance spot archives](https://data.binance.vision/?prefix=data/spot/monthly/klines/BTCUSDT/1m/). The builder checks each SHA-256 before unzipping and converts microsecond times to UTC. The shipped sample contains derived labels only. From the repository root with Node and unzip installed, run

```sh
cd verification/practice
node scripts/build-quarters.mjs /path/to/archives > /tmp/quarter.mjs
diff public/myfinance/committee/pitch/quarter.mjs /tmp/quarter.mjs
node scripts/test-forward.mjs
```

## Could a posting delay explain the difference?

[Try the three purchases](https://myfinance.aryansaini.dev/myfinance/#reconcile/dates). Use fictional records only. Try same-day matching and then two days. With two days, four pairs are possible together. Two occur in every largest matching. The other two can be swapped. This cannot prove that a merchant or a posted transaction is the same.

Only posted rows within the chosen number of calendar days and with identical signed cents can pair. Within each amount, sort the dates and take the earliest compatible pair. If the earliest dates are incompatible, the earlier one cannot match any later row. If compatible, any two crossing matches can be uncrossed without violating the window. That gives a maximum count. To distinguish fixed from interchangeable pairs the solver looks for cycles in the residual graph, including the source and sink so it also catches exchanges with unmatched rows. It represents intervals compactly for repeated amounts.

The preview never posts transactions or modifies the exact statement result. The optional report includes signed amounts, dates and file line numbers. Keep it private. The listed unpaired lines can change between equally good matchings.

From verification/practice, run `node scripts/test-posting-window.mjs` to compare against exhaustive enumeration on 63,504 small inputs and stress 5,000-row files. With Playwright and Chromium available run `python scripts/next-ui.py` for both flows.
