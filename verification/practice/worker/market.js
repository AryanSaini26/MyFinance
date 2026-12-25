import {
  names,
  instrument,
  isStock,
  venues,
  quote,
  fromBook,
  fresh,
} from "../public/myfinance/ledger.mjs";
const intervals = {
  "1D": [15, "15m", 96],
  "1W": [60, "1h", 168],
  "1M": [240, "4h", 180],
};
const cache = new Map(),
  pending = new Map();
const cooling = new Map();
const reason = (e) =>
  e?.name === "TimeoutError"
    ? "timeout"
    : [
          "throttled",
          "upstream",
          "provider",
          "stale",
          "window",
          "invalid",
          "network",
          "timeout",
          "deadline",
        ].includes(e?.message)
      ? e.message
      : "invalid";
async function api(url, payload, deadline) {
  const left = deadline - Date.now();
  if (left <= 0) throw Error("deadline");
  const venue = payload ? "Hyperliquid" : "Kraken";
  if (cooling.get(venue) > Date.now()) throw Error("throttled");
  const r = await fetch(url, {
    signal: AbortSignal.timeout(Math.min(3000, left)),
    redirect: "error",
    headers: { Accept: "application/json" },
    ...(payload && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  }).catch((e) => {
    throw Error(e?.name === "TimeoutError" ? "timeout" : "network");
  });
  if (r.status === 429) {
    const value = r.headers.get("Retry-After");
    const seconds =
      Number(value) || (Date.parse(value) - Date.now()) / 1000 || 5;
    cooling.set(venue, Date.now() + 1000 * Math.max(1, Math.min(seconds, 300)));
    throw Error("throttled");
  }
  if (!r.ok) throw Error(r.status >= 500 ? "upstream" : "provider");
  return r.json();
}
const hl = (body, until) =>
  api("https://api.hyperliquid.xyz/info", body, until);
// Kraken AssetPairs lists the REST result key and the alternate name.
const pairs = {
  BTC: ["XXBTZUSD", "XBTUSD"],
  ETH: ["XETHZUSD", "ETHUSD"],
  SOL: ["SOLUSD"],
  LINK: ["LINKUSD"],
  AVAX: ["AVAXUSD"],
};
async function kraken(symbol, path, option, until) {
  const pair = pairs[symbol];
  if (!pair) throw Error("invalid");
  const data = await api(
    "https://api.kraken.com/0/public/" +
      path +
      "?pair=" +
      pair.at(-1) +
      "&" +
      option,
    undefined,
    until,
  );
  if (data.error?.length) throw Error("provider");
  const keys = Object.keys(data.result).filter((k) => k !== "last");
  if (keys.length !== 1 || !pair.includes(keys[0])) throw Error("invalid");
  return data.result[keys[0]];
}
export async function book(symbol, source, until = Date.now() + 3000) {
  if (
    !Object.hasOwn(names, symbol) ||
    typeof symbol !== "string" ||
    !venues.includes(source)
  )
    throw Error();
  let q;
  if (isStock(symbol) !== (source === venues[2])) throw Error();
  if (source !== venues[1]) {
    q = fromBook(
      await hl({ type: "l2Book", coin: instrument(symbol) }, until),
      symbol,
    );
  } else {
    const at = Date.now(),
      {
        bids: [[b, bs]],
        asks: [[a, as]],
      } = await kraken(symbol, "Depth", "count=1", until);
    q = quote(symbol, source, at, b, a, bs, as);
  }
  if (!fresh(q)) throw Error("stale");
  return q;
}
async function candles(symbol, period, source, now, until) {
  const [min, i, count] = intervals[period],
    step = min * 60000,
    end = Math.floor(now / step) * step,
    start = end - count * step;
  let points;
  if (isStock(symbol) !== (source === venues[2])) throw Error();
  if (source !== venues[1]) {
    const arr = await hl(
      {
        type: "candleSnapshot",
        req: {
          coin: instrument(symbol),
          interval: i,
          startTime: start,
          endTime: now,
        },
      },
      until,
    );
    points = arr
      .filter((x) => x.s === instrument(symbol) && x.i === i)
      .map((x) => [x.t, +x.c, +x.o, +x.h, +x.l, +x.v]);
  } else {
    const arr = await kraken(symbol, "OHLC", "interval=" + min, until);
    points = arr.map((x) => [x[0] * 1000, +x[4], +x[1], +x[2], +x[3], +x[6]]);
  }
  points = points.filter(([t]) => t >= start && t < end);
  if (
    points.length !== count ||
    points.some(
      ([t, p], j) => t !== start + j * step || !Number.isFinite(p) || p <= 0,
    )
  )
    throw Error("window");
  return {
    source,
    points: points.map(([t, p, o, h, l, v]) =>
      l > 0 &&
      h >= Math.max(p, o) &&
      l <= Math.min(p, o) &&
      v >= 0 &&
      [h, v].every(Number.isFinite)
        ? [t + step, p, o, h, l, v]
        : [t + step, p],
    ),
  };
}
export async function marketData(r, path) {
  const [symbol, period, ...extra] = path.split("/");
  if (
    r.method !== "GET" ||
    !Object.hasOwn(names, symbol) ||
    extra.length ||
    !(period === "book" || Object.hasOwn(intervals, period))
  )
    return new Response(null, { status: 404 });
  const isBook = period === "book";
  // Explicit book requests are used for held positions. A provider outage
  // cannot re-price a perpetual with spot or strand an existing spot holding.
  const selected = r.url ? new URL(r.url).searchParams.get("venue") : null;
  if (
    selected !== null &&
    (!venues.includes(selected) || isStock(symbol) !== (selected === venues[2]))
  )
    return new Response(null, { status: 404 });
  const slot = selected ? path + ":" + selected : path;
  const step = isBook ? 0 : intervals[period][0] * 60000;
  const deadline = Date.now() + 6500;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const now = Date.now();
      const bucket = step ? Math.floor(now / step) : 0;
      const key = slot + ":" + bucket;
      let entry = cache.get(slot);
      // Discard entries from the future after a system clock correction.
      if (
        !entry ||
        entry.key !== key ||
        entry.cachedAt > now ||
        entry.expires <= now ||
        (isBook && !fresh(entry.value, now))
      ) {
        if (!pending.has(key)) {
          const fetchOne = (src) =>
            isBook
              ? book(symbol, src, deadline)
              : candles(symbol, period, src, now, deadline);
          const primary = selected || (isStock(symbol) ? venues[2] : venues[0]);
          let recovered;
          const result = fetchOne(primary)
            .catch((error) => {
              if (selected || isStock(symbol)) throw error;
              recovered = reason(error);
              return fetchOne(venues[1]).catch((e) => {
                throw Object.assign(Error(reason(e)), { primary: recovered });
              });
            })
            .then((value) => {
              const ready = Date.now();
              const expires = isBook
                ? ready + 1500
                : Math.min((bucket + 1) * step, ready + 30000);
              const item = { key, value, expires, cachedAt: ready, recovered };
              if (expires > ready) cache.set(slot, item);
              return item;
            })
            .finally(() => pending.delete(key));
          pending.set(key, result);
        }
        const wait = deadline - Date.now();
        if (wait <= 0) throw Error("deadline");
        const limit = AbortSignal.timeout(wait);
        entry = await Promise.race([
          pending.get(key),
          new Promise((_, reject) =>
            limit.addEventListener("abort", () => reject(Error("deadline")), {
              once: true,
            }),
          ),
        ]);
      }
      const ready = Date.now();
      const left = entry.expires - ready;
      if (left <= 0 || entry.cachedAt > ready) continue; // one retry if an in-flight call crossed a boundary
      if (isBook && !fresh(entry.value, ready)) throw Error("stale");
      return Response.json(entry.value, {
        headers: {
          ...(entry.recovered ? { "X-Market-Recovery": entry.recovered } : {}),
          "Cache-Control": isBook
            ? "no-store"
            : "public, max-age=" +
              Math.floor(left / 1000) +
              ", must-revalidate",
        },
      });
    }
    throw Error("window");
  } catch (err) {
    return Response.json(
      { error: "Market data unavailable" },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Market-Reason": reason(err),
          ...(err.primary ? { "X-Market-Primary": err.primary } : {}),
        },
      },
    );
  }
}
