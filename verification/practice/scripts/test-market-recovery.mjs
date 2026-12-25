import assert from "node:assert/strict";
import { marketData } from "../worker/market.js";
import { chartHistory, closeSummary, matchingCloses } from "../public/myfinance/candles.mjs";

const saved = globalThis.fetch;
try {
  let hits = 0;
  const step = 900000;
  const end = Math.floor(Date.now() / step) * step;
  const points = Array.from({ length: 96 }, (_, i) => [
    end + step * (i - 95),
    100,
  ]);
  const get = (venue, now = end) =>
    chartHistory("BTC", "1D", new AbortController().signal, now, venue);
  globalThis.fetch = async (url) => {
    assert.ok(url.endsWith("?venue=Kraken"));
    hits++;
    return Response.json({ source: "Hyperliquid", points });
  };
  await assert.rejects(get("Kraken"));
  assert.equal(hits, 1);
  for (const wrong of [
    { symbol: "ETH" }, { period: "1M" },
    { points: [[points[0][0], 100, 95, 90, 80, 5], ...points.slice(1)] },
  ]) {
    globalThis.fetch = async () => Response.json({ source: "Kraken", points, ...wrong });
    await assert.rejects(get("Kraken"));
  }
  globalThis.fetch = async () => Response.json({ source: "Kraken", points });
  assert.deepEqual((await get("Kraken")).points, points);
  const summary = closeSummary(await get("Kraken"));
  const quote = { symbol: "BTC", source: "Kraken", at: end };
  assert.equal(summary.market, "Kraken spot");
  assert.equal(summary.span, "23h 45m");
  assert.equal(matchingCloses(summary, quote, end), true);
  assert.equal(matchingCloses(summary, { ...quote, source: "Hyperliquid" }, end), false);
  assert.equal(matchingCloses(summary, { ...quote, symbol: "ETH" }, end), false);
  assert.equal(matchingCloses(summary, null, end), false);
  assert.equal(matchingCloses(summary, quote, end + 12001), false);
  assert.equal(matchingCloses(summary, { ...quote, at: end + step }, end + step), false);
  globalThis.fetch = async () => {
    throw Error("offline");
  };
  assert.equal((await get("Kraken", end + step)).delayedUntil, end);
  const delayed = closeSummary(await get("Kraken", end + step));
  assert.equal(matchingCloses(delayed, quote, end), false);
  await assert.rejects(get("Kraken", end + 2 * step));
  let count = 0;
  globalThis.fetch = async (url) => {
    if (url.includes("kraken"))
      return Response.json({
        result: {
          [new URL(url).searchParams.get("pair")]: {
            bids: [[98, 1]],
            asks: [[100, 1]],
          },
        },
      });
    if (++count === 1) throw new DOMException("request", "TimeoutError");
    return new Response(null, {
      status: 429,
      headers: { "Retry-After": "30" },
    });
  };
  const market = (sym) => marketData({ method: "GET" }, sym + "/book");
  assert.equal(
    (await market("BTC")).headers.get("X-Market-Recovery"),
    "timeout",
  );
  assert.equal(
    (await market("SOL")).headers.get("X-Market-Recovery"),
    "throttled",
  );
  assert.equal(
    (await market("ETH")).headers.get("X-Market-Recovery"),
    "throttled",
  );
  assert.equal(count, 2);
  const unavailable = await market("AAPL");
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("X-Market-Reason"), "throttled");
  assert.equal(unavailable.headers.get("Cache-Control"), "no-store");
  console.log(
    "Market timeout, throttle cooldown, source pinning and expired windows passed.",
  );
} finally {
  globalThis.fetch = saved;
}

await import("./test-market-matrix.mjs");
