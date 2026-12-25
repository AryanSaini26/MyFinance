// Deterministic provider fixtures. No external requests or persistent state.
import assert from "node:assert/strict";
import { marketRoute } from "../worker/chart-edge.js";
import { chartHistory } from "../public/myfinance/candles.mjs";
import { names, venues, isStock } from "../public/myfinance/ledger.mjs";

const symbols = Object.keys(names);
const periods = {
  "1D": [900000, 96, "15m"],
  "1W": [3600000, 168, "1h"],
  "1M": [14400000, 180, "4h"],
};
const pairs = {
  XBTUSD: "XXBTZUSD",
  ETHUSD: "XETHZUSD",
  SOLUSD: "SOLUSD",
  LINKUSD: "LINKUSD",
  AVAXUSD: "AVAXUSD",
};
const saved = { fetch: globalThis.fetch, now: Date.now };
const get = (path, venue) =>
  marketRoute(
    new Request(
      "https://demo.invalid/" +
        path +
        (venue ? "?venue=" + encodeURIComponent(venue) : ""),
    ),
    path,
  );
const burst = (path) =>
  Promise.all(Array.from({ length: 16 }, () => get(path)));
let now = Date.UTC(2090, 0, 1),
  calls = 0,
  mode,
  cross;

async function provider(url, options) {
  calls++;
  if (mode === "offline") throw Error("offline");
  if (url.includes("kraken")) {
    const params = new URL(url).searchParams;
    const key =
      mode === "wrong"
        ? params.get("pair") === "XBTUSD"
          ? "XETHZUSD"
          : "XXBTZUSD"
        : pairs[params.get("pair")];
    if (url.includes("Depth"))
      return Response.json({
        result: { [key]: { bids: [[90, 1]], asks: [[95, 1]] } },
      });
    const [step, count] = Object.values(periods).find(
      ([ms]) => ms === +params.get("interval") * 60000,
    );
    const bars = Array.from({ length: count + 1 }, (_, i) => [
      (now + (i - count) * step) / 1000,
      90,
      100,
      80,
      95,
      0,
      2,
    ]);
    return Response.json({ result: { last: now / 1000, [key]: bars } });
  }
  if (mode === "fallback") throw Error("offline");
  const { type, coin, req } = JSON.parse(options.body);
  if (type === "l2Book")
    return Response.json({
      coin,
      time: now - 11999,
      levels: [[{ px: 90, sz: 1 }], [{ px: 95, sz: 1 }]],
    });
  const [step, count] = Object.values(periods).find(
    ([, , interval]) => interval === req.interval,
  );
  if (cross) {
    now += 100;
    cross = false;
  }
  // Include the provider's still-open bar. Its closing value must never appear.
  return Response.json(
    Array.from(
      { length: mode === "stale" ? count - 1 : count + 1 },
      (_, i) => ({
        s: mode === "wrong" ? "OTHER" : req.coin,
        i: req.interval,
        t: req.startTime + i * step,
        c: i + 100,
        o: 100,
        l: 90,
        h: 300,
        v: 1,
      }),
    ),
  );
}

try {
  Date.now = () => now;
  globalThis.fetch = provider;
  assert.equal(symbols.length, 10);
  for (const symbol of symbols) {
    const stock = isStock(symbol);
    const primary = stock ? venues[2] : venues[0];
    for (const [period, [step, count]] of Object.entries(periods)) {
      const path = symbol + "/" + period;
      now = (Math.floor(now / 86400000) + 1) * 86400000;
      mode = "valid";
      const before = calls;
      for (const r of await burst(path)) {
        assert.equal(r.status, 200);
        const data = await r.json();
        assert.equal(data.source, primary);
        assert.equal(data.points.length, count);
        assert.deepEqual(data.points.at(-1).slice(0, 2), [now, count + 99]);
      }
      assert.equal(calls - before, 1);
      for (const venue of venues) {
        const valid = stock === (venue === venues[2]);
        const r = await get(path, venue);
        assert.equal(r.status, valid ? 200 : 404);
        if (valid) assert.equal((await r.json()).source, venue);
      }

      now += step;
      mode = "offline";
      assert.equal((await get(path)).status, 503);
      mode = "stale";
      assert.equal((await get(path, primary)).status, 503);
      mode = "wrong";
      assert.equal((await get(path, primary)).status, 503);
      if (!stock) assert.equal((await get(path, "Kraken")).status, 503);

      mode = "valid";
      now += step - 50;
      cross = true;
      const atClose = calls;
      for (const r of await burst(path))
        assert.equal((await r.json()).points.at(-1)[0], now - 50);
      assert.equal(calls - atClose, 2); // one shared retry after crossing a close

      now += step - 50;
      mode = "fallback";
      for (const cache of ["miss", "hit"]) {
        const r = await get(path);
        if (stock) {
          assert.equal(r.status, 503);
          break;
        }
        assert.equal(r.headers.get("X-Chart-Cache"), cache);
        assert.equal(r.headers.get("X-Market-Recovery"), "network");
        assert.equal((await r.json()).source, "Kraken");
      }
    }

    mode = "valid";
    const path = symbol + "/book";
    assert.equal((await get(path, primary)).status, 200);
    now += 5;
    mode = "offline";
    assert.equal((await get(path, primary)).status, 503);
    if (!stock) {
      mode = "wrong";
      assert.equal((await get(path, "Kraken")).status, 503);
      mode = "valid";
      assert.equal((await get(path, "Kraken")).status, 200);
    }
    now = (Math.floor(now / 86400000) + 1) * 86400000;
  }

  for (const symbol of symbols) {
    const venue = isStock(symbol) ? venues[2] : "Kraken";
    for (const [period, [step, count]] of Object.entries(periods)) {
      const load = () =>
        chartHistory(symbol, period, new AbortController().signal, now, venue);
      const points = Array.from({ length: count }, (_, i) => [
        now + (i - count + 1) * step,
        100,
      ]);
      globalThis.fetch = async (url) => {
        if (url.includes("hyperliquid")) throw Error("offline");
        return Response.json({ source: "Hyperliquid", points });
      };
      await assert.rejects(load());
      globalThis.fetch = async () => Response.json({ source: venue, points });
      assert.equal((await load()).source, venue);
      globalThis.fetch = async () => {
        throw Error("offline");
      };
      now += step;
      assert.equal((await load()).delayedUntil, now - step);
      now += step;
      await assert.rejects(load());
      now = (Math.floor(now / 86400000) + 1) * 86400000;
    }
  }
  console.log(
    "30 chart windows passed venue, concurrency, recovery, close and expiry checks.",
  );
} finally {
  globalThis.fetch = saved.fetch;
  Date.now = saved.now;
}
