import assert from "node:assert/strict";
import { fillReceipt } from "../public/myfinance/fill-receipt.mjs";
import { portfolio } from "../public/myfinance/ledger.mjs";

const t = Date.UTC(2026, 10, 4);
const base = {
  symbol: "BTC", source: "Kraken", side: "buy", at: t + 12000, quotedAt: t,
  units: 10000, px: 91000000000, levelSize: 30000,
};
const { rows } = portfolio([
  { ...base, id: "first" },
  { ...base, id: "other", symbol: "ETH" },
  { ...base, id: "last", kind: "stop-limit" },
]);
const fill = rows.at(-1);
const orders = [{ ...fill, status: "filled", created: t - 1, stop: 92000000000, limit: 93000000000 }];
const receipt = fillReceipt(fill, orders, rows);
const quote = Object.fromEntries(receipt.quote);
assert.equal(quote.Reference, "Kraken spot");
assert.equal(quote["Depth request"], "2026-11-04 00:00:00.000 UTC");
assert.equal(quote["Quote age"], "12,000 ms · within 12 s limit");
assert.equal(quote["Ask size"], "0.03 shown − 0.01 used = 0.02 left before fill");
assert.equal(Object.fromEntries(receipt.cash)["Account cash"], "$8,179.08 → $7,268.62");
assert.match(Object.fromEntries(receipt.order).Stop, /Trigger time and trigger quote were not saved/);
assert.equal(Object.fromEntries(receipt.order).Limit, "Maximum $93,000.00 · met");
assert.match(fillReceipt(fill).order[0][1], /Original order unavailable/);
assert.match(fillReceipt(fill, [{...orders[0], symbol:"ETH"}]).order[0][1], /Original order unavailable/);
const legacy = fillReceipt({ ...fill, quotedAt: undefined, levelSize: undefined, source: undefined });
assert.deepEqual(Object.fromEntries(legacy.quote), {
  Reference: "Venue not recorded", "Ask size": "Size not recorded", "Book time": "Not recorded",
  Execution: "2026-11-04 00:00:12.000 UTC", "Quote age": "Unavailable",
});
const age = at => Object.fromEntries(fillReceipt({ ...fill, at }).quote)["Quote age"];
assert.match(age(t + 12001), /outside 12 s/);
assert.match(age(t - 3000), /ahead by 3,000 ms · within 3 s/);
assert.match(age(t - 3001), /outside 3 s/);
const tiny = portfolio([{ ...base, units: 1000000, px: 123456 }]).rows[0];
assert.equal(Object.fromEntries(fillReceipt(tiny).cash).Gross, "1 × $0.123456 ≈ $0.12");
console.log("Verified fill provenance, shared depth, fee arithmetic, missing records and clock skew.");
