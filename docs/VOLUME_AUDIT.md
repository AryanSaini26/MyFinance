# When two orders need the same trade

[Open the replay](https://myfinance.aryansaini.dev/myfinance/committee/pitch/?study=volume) · [Try a bank statement instead](https://myfinance.aryansaini.dev/myfinance/#reconcile/overlap)

At 00:41 UTC on June 1, 2025, three simulated orders for 0.10 BTC each would pass a volume check one at a time. The first two require 0.20 BTC in their combined 40 seconds. Only 0.18635 BTC qualifies. The burst at second 41 comes too late for either. Try 0.09317 BTC each. One more lot per order breaks the limit.

## Repeat with your own minute

Use **Save inputs** in the demo. Replace the 60 per-second capacities and the orders, then open the JSON in the same tab or use the CLI. Keep all data on the same side, instrument and price filter. Never include identifiers from an account. Use abstract IDs with letters, digits, underscores or hyphens. Downloads contain order sizes and derived quantities.

```sh
cd verification/practice
node scripts/check-volume.mjs orders.json 100 > allocation.json
```

Exit 0 means all demands fit. Exit 1 means there is a shortage. Exit 2 means invalid input. The optional whole percentage controls the share of each second available across all orders, rounded down to whole lots. Each order is active from start inclusive to end exclusive, measured in seconds. Capacity and demand are integer lots. The CLI accepts up to 32 orders and 64 KiB of JSON.

At each second allocate available lots to active orders by earliest deadline. Swapping a later deadline for an earlier one never invalidates a later fill of the displaced order. This maximizes total matched lots. From unsatisfied orders visit every eligible second and every order that took lots there. That set of seconds is saturated, and all of its consumers are in the set. The difference between their total demand and that capacity certifies the minimum shortfall. Transfers describe one allocation. A binary search also finds the largest equal size that fits without increasing any order.

## Reproduce the sample and all comparisons

Download the [Binance spot daily BTCUSDT aggregate trades](https://data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2025-06-01.zip) and compare the [published checksum](https://data.binance.vision/data/spot/daily/aggTrades/BTCUSDT/BTCUSDT-aggTrades-2025-06-01.zip.CHECKSUM). The builder verifies the archive, reads 645,948 aggregate trades and derives one 60-number series for the UI. No raw trades are included. [Field definitions](https://github.com/binance/binance-public-data).

```sh
# From verification/practice with Python 3.10+ and Node 24
set -o pipefail
python scripts/build-volume.py BTCUSDT-aggTrades-2025-06-01.zip --verify | node scripts/test-volume.mjs --verify
node scripts/test-posting-window.mjs
python scripts/tape-ui.py
```

Every minute after the first uses the previous minute's last trade as the limit. Count buy-initiated trades at or below that limit in lots of 0.00001 BTC. Start three simulated buys at seconds 0, 10 and 20 for 30 seconds each, at 100% participation. For every minute and size, the independent Python oracle examines every nonempty order subset and its eligible seconds. The example is the first 0.10 BTC conflict where the union of all three windows has enough volume.

| BTC per order | All pass separately, of 1,439 minutes | Of those, fail together |
|---:|---:|---:|
| 0.01 | 781 | 2 |
| 0.025 | 756 | 12 |
| 0.05 | 683 | 52 |
| 0.10 | 514 | 74 |
| 0.25 | 305 | 59 |

This is a volume constraint under an explicit participation model. Historical executions cannot tell us whether hypothetical orders would have executed. The replay omits the order book, queue priority, fees and market impact. This is one day of one instrument. Neither market performance nor adoption can be inferred.

## The same constraint on statement rows

When multiple identical purchases need the same ledger row, the posting checker lists the competing file lines and every eligible counterpart. It follows all candidate pairs and matched reverse pairs on both sides, keeping the original matching and forced-pair analysis separate. Sorting by signed amount and date finds the smallest date tolerance that would permit a complete pairing. Different counts per amount cannot be repaired with date tolerance alone. Preview up to seven days. Always verify the original receipts. No rows are written.
