import { instrument, names, venues, isStock } from "./ledger.mjs";
const ranges = {
  "1D": [900000, 96, "15m"],
  "1W": [3600000, 168, "1h"],
  "1M": [14400000, 180, "4h"],
};
const saved = new Map();
// Never use this client cache for order execution, valuation or the live midpoint.
export async function chartHistory(
  symbol,
  period,
  signal,
  now = Date.now(),
  venue,
) {
  if (!Object.hasOwn(names, symbol) || !Object.hasOwn(ranges, period))
    throw Error();
  const [step, count, interval] = ranges[period],
    end = Math.floor(now / step) * step,
    start = end - count * step;
  const allowed = isStock(symbol) ? [venues[2]] : venues.slice(0, 2);
  if (venue && !allowed.includes(venue)) throw Error();
  const key = [symbol, period, venue].join(":"),
    prior = saved.get(key);
  if (prior?.end === end) return prior.value;
  const valid = (points) =>
    Array.isArray(points) &&
    points.length === count &&
    points.every(
      ([t, c], i) =>
        t === start + (i + 1) * step && Number.isFinite(c) && c > 0,
    );
  let value;
  let retry = venue !== venues[1];
  const query = venue ? "?venue=" + encodeURIComponent(venue) : "";
  try {
    try {
      const r = await fetch("/api/markets/" + symbol + "/" + period + query, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(7800)]),
        credentials: "omit",
      });
      if (
        r.status === 429 ||
        ["Reason", "Primary"].some(
          (h) => r.headers.get("X-Market-" + h) === "throttled",
        )
      )
        retry = false;
      if (!r.ok) throw Error();
      value = await r.json();
      if (
        !allowed.includes(value.source) ||
        (venue && venue !== value.source) ||
        !valid(value.points)
      )
        throw Error();
      if (r.headers.has("X-Market-Recovery")) value.fallback = true;
    } catch {
      if (!retry || signal.aborted) throw Error();
      const coin = instrument(symbol);
      const r = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(5800)]),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "candleSnapshot",
          req: { coin, interval, startTime: start - step, endTime: now },
        }),
      });
      if (!r.ok) throw Error();
      const raw = await r.json(),
        points = raw
          .filter(
            (b) =>
              b.s === coin && b.i === interval && b.t >= start && b.t < end,
          )
          .map((b) => [b.t + step, +b.c, +b.o, +b.h, +b.l, +b.v]);
      if (
        !valid(points) ||
        points.some(
          ([, c, o, h, l, v]) =>
            ![o, h, l, v].every(Number.isFinite) ||
            l <= 0 ||
            l > Math.min(c, o) ||
            h < Math.max(c, o) ||
            v < 0,
        )
      )
        throw Error();
      value = {
        fallback: true,
        source: isStock(symbol) ? venues[2] : venues[0],
        points,
      };
    }
  } catch (error) {
    // The previous completed window may be inspected for one more interval.
    // It is never recorded as a fresh hit or supplied to trading or returns.
    if (!signal.aborted && prior?.end === end - step)
      return { ...prior.value, delayedUntil: prior.end };
    throw error;
  }
  saved.set(key, { value, end });
  return value;
}
