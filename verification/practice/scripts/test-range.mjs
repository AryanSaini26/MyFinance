import assert from "node:assert/strict";
import { measureRange } from "../public/terminal/range-measure.mjs";
const a = [100, 120, 90, 110],
  times = [0, 1, 2, 3].map((d) => d * 86400000),
  other = [100, 102, 101, 104];
const m = measureRange(a, times, 3, 0, other);
assert.deepEqual(m, measureRange(a, times, 0, 3, other));
assert.equal(m.change, 10);
assert.equal(m.drawdown, -0.25);
assert.equal(m.low, 90);
assert.equal(m.high, 120);
assert.ok(Math.abs(m.rate - 0.1) < 1e-10 && Math.abs(m.excess - 0.06) < 1e-10);
assert.equal(m.annual, null);
assert.equal(measureRange(a, times, 2, 2).rate, 0);
assert.equal(measureRange(a, times, 2, 3).drawdown, 0);
assert.equal(measureRange(a, times, 0, 3, [100, 102, null, 104]).excess, null);
assert.equal(measureRange(a, [0, 1, 2, 4], 0, 3, null, 1), null);
assert.equal(measureRange(a, [0, 1, 3, 2], 0, 3), null);
assert.equal(measureRange([0, 1], [0, 1], 0, 1), null);
assert.equal(measureRange([1, null, 2], [0, 1, 2], 0, 2), null);
assert.equal(measureRange([1, 4], [0, 2 * 31536000000], 0, 1).annual, 1);
console.log(
  "Reversed ranges, endpoints, gaps, invalid closes, selected drawdown and excess return passed.",
);

import { readReceipt } from "../public/myfinance/receipt.mjs";
const good = {
  ok: true,
  mode: "synthetic",
  sha: "a".repeat(40),
  checked_at: new Date(0).toISOString(),
  deliveries: 2,
  transactions: 2,
  ledger_events: 2,
  duplicates: 0,
  p95_ms: 2,
  samples: 4,
  uptime_seconds: 4,
};
assert.equal(readReceipt(good, 0).stale, false);
assert.equal(readReceipt(good, 960001).stale, true);
for (const bad of [
  { ok: false },
  { duplicates: 1 },
  { samples: 0 },
  { sha: "unknown" },
  { mode: "personal" },
  { checked_at: "none" },
])
  assert.equal(readReceipt({ ...good, ...bad }, 0), null);
