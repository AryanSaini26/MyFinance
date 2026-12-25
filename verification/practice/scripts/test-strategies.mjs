import assert from "node:assert/strict";
import { simulate, rules } from "../public/myfinance/strategies.mjs";
import { listings } from "../public/myfinance/universe.mjs";
import { readFileSync } from "node:fs";
const universe = readFileSync("public/myfinance/iex.py.txt", "utf8")
  .split("SYMBOLS = ")[1]
  .split("\n")[0]
  .match(/[A-Z]+/g);
assert.deepEqual(universe, Object.keys(listings));
assert.equal(universe.length, 60);
const a = Array(204).fill(100);
a[100] = 130;
const spike = simulate(a, "trend", 120, 0);
assert.equal(spike.log[0].i, 101);
assert.equal(spike.log[0].px, 100);
assert.equal(spike.value, 10000);
for (const rule of Object.keys(rules)) {
  const prices = a.map((_, i) => 100 + Math.sin(i / 4) * 10);
  for (const days of [30, 60, 120]) {
    const r = simulate(prices, rule, days, 5);
    assert.equal(r.equity.length, days + 1);
    assert.ok(r.draw <= 0 && r.draw >= -1);
    assert.ok(r.value <= simulate(prices, rule, days, 0).value + 1e-7);
    const changed = prices.slice();
    changed[203] = 500;
    const alt = simulate(changed, rule, days, 5);
    assert.deepEqual(r.equity.slice(0, -1), alt.equity.slice(0, -1));
    assert.deepEqual(
      r.log.map((x) => x.i),
      alt.log.map((x) => x.i),
    );
  }
}
assert.throws(() => simulate([1, 2], "dip"));
console.log(
  "Verified 60 ticker parity, 6 strategies, 3 horizons, no same-close fills, fee drag and causal signals.",
);
import { chartHistory } from "../public/myfinance/candles.mjs";
const realFetch = globalThis.fetch;
try {
  let direct = 0;
  const now = Date.now(),
    step = 900000,
    end = Math.floor(now / step) * step;
  globalThis.fetch = async (url, opt) => {
    if (url.startsWith("/api/markets/"))
      return new Response(null, { status: 503 });
    assert.equal(url, "https://api.hyperliquid.xyz/info");
    const { req } = JSON.parse(opt.body);
    direct++;
    return Response.json(
      Array.from({ length: 97 }, (_, i) => ({
        s: req.coin,
        i: "15m",
        t: end + (i - 96) * step,
        c: 102,
        o: 103,
        h: 104,
        l: req.coin === "AVAX" ? 105 : 100,
        v: 25,
      })),
    );
  };
  const ac = new AbortController(),
    get = (s) => chartHistory(s, "1D", ac.signal, now);
  assert.equal((await get("ETH")).points.at(-1)[0], end);
  assert.equal((await get("ETH")).points.length, 96);
  assert.equal(direct, 1);
  await assert.rejects(get("AVAX"));
  console.log(
    "Fallback excludes open bars, rejects malformed candles and reuses a completed period.",
  );
} finally {
  globalThis.fetch = realFetch;
}
