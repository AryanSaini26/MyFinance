export const periods = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "5Y", "All"];
export const equity = (s) =>
  /^[A-Z][A-Z.]{0,8}$/.test(s) && !s.endsWith(".") && !s.includes("..");
export const cryptoPair = (s) => ["BTC/USD", "ETH/USD", "SOL/USD"].includes(s);
export const metal = (s) => s === "XAU" || s === "XAG";
const day = (d) => d.toISOString().slice(0, 10),
  date = (t) => new Date(t + "T00:00:00Z");
export function cleanBars(raw) {
  if (!Array.isArray(raw) || raw.length > 10000)
    throw Error("Unexpected daily data.");
  const seen = new Map();
  for (const bar of raw) {
    const d = String(bar?.t).slice(0, 10);
    if (
      !/^\d{4}-\d\d-\d\d$/.test(d) ||
      !Number.isFinite(date(d).getTime()) ||
      day(date(d)) !== d ||
      d > day(new Date()) ||
      !Number.isFinite(bar.c) ||
      bar.c <= 0 ||
      bar.c > 1e10
    )
      throw Error("Invalid date or closing price.");
    if (seen.has(d) && seen.get(d) !== bar.c)
      throw Error("Conflicting closes on " + d);
    seen.set(d, bar.c);
  }
  if (seen.size < 2) throw Error("Fewer than two valid daily prices.");
  return [...seen]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, p]) => ({ d, p }));
}
export function csv(text) {
  const lines = text
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (lines.shift()?.trim().toLowerCase() !== "date,close")
    throw Error("Use date,close as the first line.");
  return cleanBars(
    lines.map((row) => {
      const [t, c, ...ex] = row.split(",");
      if (ex.length || !/^\d{4}-\d\d-\d\d$/.test(t) || !/^\d+(\.\d+)?$/.test(c))
        throw Error("Use YYYY-MM-DD and a numeric USD close.");
      return { t, c: Number(c) };
    }),
  );
}
export function windowOf(points, period) {
  if (points.length < 2 || !periods.includes(period)) return null;
  if (period === "All") return points;
  const last = points.at(-1),
    target = date(last.d);
  if (period === "1D")
    return date(last.d) - date(points.at(-2).d) <= 7 * 86400000
      ? points.slice(-2)
      : null;
  if (period === "1W") target.setUTCDate(target.getUTCDate() - 7);
  else if (period === "YTD") target.setUTCMonth(0, 0);
  else {
    const n = parseInt(period) * (period.endsWith("Y") ? 12 : 1),
      d = target.getUTCDate();
    target.setUTCMonth(target.getUTCMonth() - n, 1);
    const max = new Date(
      Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
    ).getUTCDate();
    target.setUTCDate(Math.min(d, max));
  }
  const idx = points.findLastIndex((x) => x.d <= day(target));
  return idx < 0 || target - date(points[idx].d) > 7 * 86400000
    ? null
    : points.slice(idx);
}
export const change = (series) => 100 * (series.at(-1).p / series[0].p - 1);
export function intersect(left, right) {
  const common = new Map(right.map((x) => [x.d, x.p]));
  return left
    .filter((x) => common.has(x.d))
    .map((x) => ({ ...x, b: common.get(x.d) }));
}
export function simulate(data, monthly) {
  if (
    !Number.isSafeInteger(monthly) ||
    monthly < 1 ||
    monthly > 1000000 ||
    data.length < 2
  )
    throw Error("Enter a whole dollar amount between 1 and 1,000,000.");
  let peak = 0,
    drawdown = 0,
    units = 0,
    cost = 0,
    prev = "",
    missing = 0;
  for (const { d, p } of data) {
    const m = d.slice(0, 7);
    if (m !== prev) {
      if (prev) {
        const num = (s) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5));
        missing += num(m) - num(prev) - 1;
      }
      units += monthly / p;
      cost += monthly;
      prev = m;
    }
    peak = Math.max(peak, p);
    drawdown = Math.min(drawdown, 100 * (p / peak - 1));
  }
  const value = units * data.at(-1).p;
  return {
    value,
    cost,
    drawdown,
    missing,
    gain: value - cost,
    lump: (cost * data.at(-1).p) / data[0].p,
  };
}
export function headlines(raw, symbol) {
  const items = new Map();
  for (const x of Array.isArray(raw?.news) ? raw.news : []) {
    try {
      const url = new URL(x.url);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        !Array.isArray(x.symbols) ||
        !x.symbols.includes(symbol) ||
        typeof x.headline !== "string" ||
        !x.headline.trim() ||
        !Number.isFinite(Date.parse(x.created_at)) ||
        Date.parse(x.created_at) > Date.now() + 60000
      )
        continue;
      items.set(x.id ?? url.href, {
        title: x.headline.slice(0, 250),
        source: String(x.source || "Alpaca").slice(0, 60),
        href: url.href,
        time: new Date(x.created_at).toISOString(),
      });
    } catch {}
  }
  return [...items.values()]
    .sort((a, b) => b.time.localeCompare(a.time))
    .slice(0, 6);
}
export function assets(rows) {
  if (!Array.isArray(rows)) throw Error("Symbol directory unavailable.");
  return rows
    .filter(
      (x) =>
        x?.status === "active" &&
        x.class === "us_equity" &&
        equity(x.symbol) &&
        typeof x.name === "string",
    )
    .map((x) => ({ s: x.symbol, label: x.name.slice(0, 110) }));
}
export function pathOf(s) {
  if (!cryptoPair(s) && !equity(s))
    throw Error("Enter an equity ticker or supported pair.");
  const start = day(new Date(Date.now() - 1840 * 86400000));
  return (
    (cryptoPair(s)
      ? "v1beta3/crypto/us/bars?symbols=" + encodeURIComponent(s)
      : "v2/stocks/" + s + "/bars?feed=iex&adjustment=split") +
    "&timeframe=1Day&limit=10000&start=" +
    start
  );
}
export async function request(url, signal, auth) {
  const u = new URL(url);
  if (
    auth &&
    ![
      "https://paper-api.alpaca.markets",
      "https://data.alpaca.markets",
    ].includes(u.origin)
  )
    throw Error("Unexpected feed");
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(14500)]),
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    headers: auth || {},
  });
  if (!response.ok)
    throw Error(
      response.status === 429
        ? "Request limit reached. Wait a minute."
        : response.status === 403
          ? "This account does not include that feed."
          : "Data unavailable (" + response.status + ").",
    );
  return response.json();
}
