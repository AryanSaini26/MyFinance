// Hosting adapter for public charts only. Quotes, order matching, portfolios,
// accounts and sessions never read or write this cache.
import { marketData } from "./market.js";
import { names, isStock, venues } from "../public/myfinance/ledger.mjs";

const intervals = {
  "1D": [900000, 96],
  "1W": [3600000, 168],
  "1M": [14400000, 180],
};
const close = (step, now) => now - (now % step);

function complete(value, symbol, step, count, end) {
  return (
    (isStock(symbol)
      ? value?.source === venues[2]
      : value?.source === venues[0] || value?.source === venues[1]) &&
    Array.isArray(value.points) &&
    value.points.length === count &&
    value.points.every((row, index) => {
      if (!Array.isArray(row) || !row.every(Number.isFinite)) return false;
      const [time, price, open, high, low, volume] = row;
      return (
        time === end - (count - index - 1) * step &&
        price > 0 &&
        (row.length === 2 ||
          (row.length === 6 &&
            low > 0 &&
            volume >= 0 &&
            low <= Math.min(open, price) &&
            high >= Math.max(open, price)))
      );
    })
  );
}

function chart(value, seconds, mode, recovery) {
  return Response.json(
    { source: value.source, points: value.points },
    {
      headers: {
        "Cache-Control":
          seconds > 0
            ? "public, max-age=" + seconds + ", must-revalidate"
            : "no-store",
        "X-Chart-Cache": mode,
        ...(recovery ? { "X-Market-Recovery": recovery } : {}),
      },
    },
  );
}

// One entry per allowlisted symbol and chart period, at most 30 in all.
// The hosted runtime can discard a warm instance at any time. HTTP caching
// also helps a returning browser after an instance change.
const charts = new Map();
let reportedReuse = false;

export async function marketRoute(request, path) {
  const [symbol, period, ...extra] = path.split("/");
  if (
    request.method !== "GET" ||
    extra.length ||
    !Object.hasOwn(names, symbol) ||
    !Object.hasOwn(intervals, period)
  )
    return marketData(request, path);

  if (request.url && new URL(request.url).searchParams.has("venue"))
    return marketData(request, path); // marks and benchmark histories require their exact instrument
  const [step, count] = intervals[period];
  const now = Date.now();
  const current = charts.get(path);
  if (
    current &&
    current.cachedAt <= now &&
    current.end === close(step, now) &&
    current.expires > now
  ) {
    if (!reportedReuse) {
      console.info("Completed chart reused");
      reportedReuse = true;
    }
    return chart(
      current.value,
      Math.floor((current.expires - now) / 1000),
      "hit",
      current.recovery,
    );
  }

  const result = await marketData(request, path);
  if (result.status !== 200) return result;
  const value = await result.json();
  // An in-flight request can straddle a close. Keep incomplete or shifted
  // windows out of the cache and let the browser try its independent source.
  const ready = Date.now();
  const end = close(step, ready);
  if (!complete(value, symbol, step, count, end))
    return Response.json(
      { error: "Chart window changed. Refresh the chart." },
      {
        status: 503,
        headers: { "Cache-Control": "no-store", "X-Market-Reason": "window" },
      },
    );

  const expires = Math.min(end + step, ready + 900000);
  const recovery = result.headers.get("X-Market-Recovery");
  charts.set(path, { value, expires, end, cachedAt: ready, recovery });
  return chart(value, Math.floor((expires - ready) / 1000), "miss", recovery);
}
