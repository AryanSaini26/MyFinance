import assert from "node:assert/strict";
import { simulate, rules, sensitivity, underwater, dailyCSV } from "../public/myfinance/strategies.mjs";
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

assert.deepEqual(underwater([9900, 12000, 9000, 12100]).map(n=>Math.round(n*100)), [-1,0,-25,0]);
for (const id of Object.keys(rules)) {
  const prices = Array.from({ length: 204 }, (_, i) => 120 + Math.sin(i/6)*8 + i/5);
  const rows = prices.map((p, i) => ({d: new Date(i*86400000).toISOString().slice(0,10), p}));
  for (const days of [30, 60, 120]) for (const bps of [0, 5, 15, 30]) {
    const base = simulate(prices, id, days, bps);
    assert.equal(Math.min(...underwater(base.equity)), base.draw);
    const csv = dailyCSV(rows,base,"BTC",bps).trim().split("\r\n");
    assert.equal(csv.length, days+2);
    assert.equal(csv.filter(line=>/,(buy|sell),/.test(line)).length, base.log.length);
    assert.equal(csv.at(-1).split(",")[5], base.value.toFixed(2));
    const shifted = sensitivity(prices, id, days, bps, "dates");
    assert.deepEqual(shifted.map(x=>x.offset), [0,7,14,21]);
    const future = prices.slice();
    future[203] *= 3;
    assert.deepEqual(sensitivity(future,id,days,bps,"dates").slice(1),shifted.slice(1));
    const fees = sensitivity(prices,id,days,bps,"fees");
    assert.deepEqual(fees.map(x=>x.cost), [0,5,15,30]);
    for (const x of [...fees,...shifted]) {
      const end = 203-x.offset;
      const rerun = simulate(prices.slice(0,end+1), id,days,x.cost);
      assert.equal(x.rule,rerun.value);
      assert.equal(x.gap, x.rule-x.hold);
      const held = (10000-x.cost)*prices[end]/prices[end-days];
      assert.ok(Math.abs(x.hold-held)<1e-8);
    }
  }
}
console.log("Verified 576 comparisons, drawdown from starting cash, 72 CSVs and shifted-window isolation.");
