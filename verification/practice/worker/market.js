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
async function api(url, payload) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(4500),
    redirect: "error",
    headers: { Accept: "application/json" },
    ...(payload && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  if (!r.ok) throw Error();
  return r.json();
}
const hl = (body) => api("https://api.hyperliquid.xyz/info", body);
async function kraken(symbol, path, option) {
  const data = await api(
    "https://api.kraken.com/0/public/" +
      path +
      "?pair=" +
      symbol +
      "USD&" +
      option,
  );
  if (data.error?.length) throw Error();
  return Object.entries(data.result).find(([k]) => k !== "last")[1];
}
export async function book(symbol, source) {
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
      await hl({ type: "l2Book", coin: instrument(symbol) }),
      symbol,
    );
  } else {
    const at = Date.now(),
      {
        bids: [[b, bs]],
        asks: [[a, as]],
      } = await kraken(symbol, "Depth", "count=1");
    q = quote(symbol, source, at, b, a, bs, as);
  }
  if (!fresh(q)) throw Error();
  return q;
}
async function candles(symbol, period, source, now) {
  const [min, i, count] = intervals[period],
    step = min * 60000,
    end = Math.floor(now / step) * step,
    start = end - count * step;
  let points;
  if (isStock(symbol) !== (source === venues[2])) throw Error();
  if (source !== venues[1]) {
    const arr = await hl({
      type: "candleSnapshot",
      req: {
        coin: instrument(symbol),
        interval: i,
        startTime: start,
        endTime: now,
      },
    });
    points = arr
      .filter((x) => x.s === instrument(symbol) && x.i === i)
      .map((x) => [x.t, +x.c, +x.o, +x.h, +x.l, +x.v]);
  } else {
    const arr = await kraken(symbol, "OHLC", "interval=" + min);
    points = arr.map((x) => [x[0] * 1000, +x[4], +x[1], +x[2], +x[3], +x[6]]);
  }
  points = points.filter(([t]) => t >= start && t < end);
  if (
    points.length !== count ||
    points.some(
      ([t, p], j) => t !== start + j * step || !Number.isFinite(p) || p <= 0,
    )
  )
    throw Error();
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
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const now = Date.now();
      const bucket = step ? Math.floor(now / step) : 0;
      const key = slot + ":" + bucket;
      let entry = cache.get(slot);
      // Discard entries from the future after a system clock correction.
      if (!entry || entry.key !== key || entry.cachedAt > now || entry.expires <= now) {
        if (!pending.has(key)) {
          const fetchOne = (src) =>
            isBook ? book(symbol, src) : candles(symbol, period, src, now);
          const primary = selected || (isStock(symbol) ? venues[2] : venues[0]);
          const result = fetchOne(primary)
            .catch((error) => {
              if (selected || isStock(symbol)) throw error;
              return fetchOne(venues[1]);
            })
            .then((value) => {
              const ready = Date.now();
              const expires = isBook
                ? ready + 1500
                : Math.min((bucket + 1) * step, ready + 30000);
              const item = { key, value, expires, cachedAt: ready };
              if (expires > ready) cache.set(slot, item);
              return item;
            })
            .finally(() => pending.delete(key));
          pending.set(key, result);
        }
        entry = await pending.get(key);
      }
      const left = entry.expires - Date.now();
      if (left <= 0 || entry.cachedAt > Date.now()) continue; // one retry if an in-flight call crossed a boundary
      return Response.json(entry.value, {
        headers: {
          "Cache-Control": isBook
            ? "no-store"
            : "public, max-age=" +
              Math.floor(left / 1000) +
              ", must-revalidate",
        },
      });
    }
    throw Error();
  } catch {
    return Response.json(
      { error: "Market data unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
