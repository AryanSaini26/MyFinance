import { cleanBars, csv, request } from "./returns.mjs";
export const canada = [
  ["RY", "Royal Bank of Canada"],
  ["SHOP", "Shopify"],
  ["TD", "Toronto-Dominion Bank"],
  ["VFV", "Vanguard S&P 500 Index ETF"],
  ["XEQT", "iShares Core Equity ETF Portfolio"],
  ["VEQT", "Vanguard All Equity ETF Portfolio"],
  ["XIU", "iShares S&P/TSX 60"],
  ["XIC", "iShares Core Canadian Equity"],
  ["ENB", "Enbridge"],
  ["CNQ", "Canadian Natural Resources"],
  ["BNS", "Scotiabank"],
  ["CM", "CIBC"],
  ["BMO", "Bank of Montreal"],
  ["CNR", "Canadian National Railway"],
  ["CP", "Canadian Pacific Kansas City"],
  ["ATD", "Alimentation Couche-Tard"],
  ["BCE", "BCE"],
  ["T", "TELUS"],
  ["FTS", "Fortis"],
  ["MFC", "Manulife"],
  ["SU", "Suncor"],
  ["TRP", "TC Energy"],
  ["WCN", "Waste Connections"],
  ["BN", "Brookfield"],
  ["BAM", "Brookfield Asset Management"],
  ["WPM", "Wheaton Precious Metals"],
  ["AEM", "Agnico Eagle"],
  ["CSU", "Constellation Software"],
  ["NTR", "Nutrien"],
  ["DOL", "Dollarama"],
  ["L", "Loblaw"],
  ["NA", "National Bank of Canada"],
  ["CVE", "Cenovus"],
  ["OTEX", "OpenText"],
].map(([s, label]) => ({ s: s + ".TO", label }));
export const isCanadian = (s) =>
  /^[A-Z][A-Z0-9]{0,8}(?:[.-][A-Z0-9]{1,4})?\.(TO|V)$/.test(s);
export function venue(s) {
  if (!isCanadian(s))
    throw Error("Use RY.TO or a Venture ticker ending in .V.");
  const venture = s.endsWith(".V"),
    base = s.slice(0, venture ? -2 : -3);
  return {
    tv: (venture ? "TSXV:" : "TSX:") + base.replaceAll("-", "."),
    av: base + (venture ? ".TRV" : ".TRT"),
  };
}
export function chart(container, s) {
  const venueMap = {
    NASDAQ:
      "AAPL AMD AMZN AVGO COIN COST GOOG GOOGL META MSFT NFLX NVDA QQQ SHOP TSLA",
    NYSE: "BRK.B JNJ JPM KO RY TD V WMT XOM",
    AMEX: "SPY SLV GLD VTI VOO",
  };
  const market = Object.keys(venueMap).find((k) =>
    venueMap[k].split(" ").includes(s),
  );
  const id = isCanadian(s) ? venue(s).tv : market ? market + ":" + s : s;

  const page =
    "https://www.tradingview.com/chart/?symbol=" + encodeURIComponent(id);
  const link = document.createElement("a");
  link.href = page;
  link.rel = "noreferrer";
  link.target = "_blank";
  link.textContent = "Open " + id + " on TradingView ↗";
  const frame = document.createElement("iframe");
  frame.setAttribute(
    "sandbox",
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",
  );
  frame.referrerPolicy = "no-referrer";
  frame.title = "Delayed chart for " + id;
  const config = {
    symbol: id,
    interval: "D",
    autosize: true,
    theme: document.body.classList.contains("light") ? "light" : "dark",
    locale: "en",
    timezone: "America/Toronto",
    style: "1",
    allow_symbol_change: !isCanadian(s),
    hide_side_toolbar: true,
    save_image: false,
    calendar: false,
    withdateranges: true,
  };
  frame.src =
    "https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#" +
    encodeURIComponent(
      JSON.stringify({
        ...config,
        width: "100%",
        height: "100%",
        utm_source: location.hostname,
        utm_medium: "widget_new",
        utm_campaign: "advanced-chart",
      }),
    );
  link.textContent = id + " chart by TradingView ↗";
  container.replaceChildren(frame, link);
}
export function alphaRows(data, s) {
  if (data?.["Meta Data"]?.["2. Symbol"] !== venue(s).av)
    throw Error(
      "Daily history unavailable. Check the ticker, personal key and free quota.",
    );
  return cleanBars(
    Object.entries(data["Time Series (Daily)"] || {}).map(([t, x]) => ({
      t,
      c: Number(x["4. close"]),
    })),
  );
}
export function adjusted(rows, events) {
  const div = new Map();
  for (const { date, amount } of events) {
    if (
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(amount) ||
      amount < 0
    )
      throw Error("Invalid cash distribution.");
    if (date <= rows[0].d || date > rows.at(-1).d || !amount) continue;
    div.set(date, (div.get(date) ?? 0) + amount);
  }
  let factor = 1;
  const result = rows.map(({ d, p }) => {
    if (div.has(d)) {
      factor *= 1 + div.get(d) / p;
      div.delete(d);
    }
    if (!Number.isFinite(factor * p) || factor * p > 1e15)
      throw Error("Invalid return series.");
    return { d, p: p * factor };
  });
  if (div.size) throw Error("Missing ex-date close. Import a complete series.");
  // Back-normalize so the most recent index value equals the last close.
  return result.map((x) => ({ d: x.d, p: x.p / factor }));
}
export async function canadianBars(s, key, signal) {
  const get = (fn) =>
    request(
      "https://www.alphavantage.co/query?" +
        new URLSearchParams({ symbol: venue(s).av, function: fn, apikey: key }),
      signal,
    );
  const price = alphaRows(await get("TIME_SERIES_DAILY"), s);
  try {
    const dist = await get("DIVIDENDS");
    if (dist.symbol !== venue(s).av || !Array.isArray(dist.data)) throw Error();
    return {
      price,
      total: adjusted(
        price,
        dist.data.map((x) => ({
          date: x.ex_dividend_date,
          amount: Number(x.amount),
        })),
      ),
    };
  } catch {
    return { price };
  }
}
export function importSeries(text) {
  const [head, ...lines] = text
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  if (head.toLowerCase() === "date,close") return { price: csv(text) };
  const columns = head
    .toLowerCase()
    .split(",")
    .map((s) => s.trim().replace(/[ _]/g, ""));
  const ix = columns.indexOf("close"),
    di = columns.indexOf("dividend"),
    ai = columns.findIndex((x) => ["adjclose", "adjustedclose"].includes(x));
  if (
    columns[0] !== "date" ||
    ix < 1 ||
    new Set(columns).size !== columns.length ||
    di === 0 ||
    (di > 0 && ai > 0) ||
    (di < 0 && ai < 0) ||
    lines.length > 10000
  )
    throw Error(
      "Choose date,close with one optional dividend or adjusted_close column.",
    );
  const data = lines.map((l) => l.trim().split(",")),
    seen = new Set();
  for (const row of data) {
    if (
      row.length !== columns.length ||
      seen.has(row[0]) ||
      ![row[ix], row[di > 0 ? di : ai]].every((x) => /^\d+(\.\d+)?$/.test(x))
    )
      throw Error("Use unique dates and numeric prices or dividends.");
    seen.add(row[0]);
  }
  const bars = (i) =>
    cleanBars(data.map((row) => ({ t: row[0], c: Number(row[i]) })));
  const price = bars(ix);
  return {
    price,
    total:
      di > 0
        ? adjusted(
            price,
            data.map((row) => ({ date: row[0], amount: Number(row[di]) })),
          )
        : bars(ai),
  };
}
export { stream } from "./depth.mjs";
