import { date } from "./validation";
const companies: Record<string, string> = {
  AAPL: "0000320193",
  MSFT: "0000789019",
  NVDA: "0001045810",
  AMZN: "0001018724",
  META: "0001326801",
  TSLA: "0001318605",
  GOOGL: "0001652044",
  GOOG: "0001652044",
  AMD: "0000002488",
  NFLX: "0001065280",
};
type Secrets = { APCA_API_KEY_ID?: string; APCA_API_SECRET_KEY?: string };
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const numeric = (v: unknown) =>
  v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))
    ? Number(v)
    : null;
const positive = (v: unknown) => (Number(v) > 0 ? numeric(v) : null);
const stamp = (v: unknown) => {
  const t =
    typeof v === "number"
      ? v * (v < 100000000000 ? 1000 : 1)
      : Date.parse(String(v));
  return Number.isFinite(t) && t > 0 && t <= Date.now() + 60000
    ? new Date(t).toISOString()
    : "";
};
type Candle = {
  day: string;
  open: number;
  high?: number;
  low?: number;
  close: number;
  volume: number | null;
};
export type Contract = {
  code: string;
  expiry: string;
  at: string;
  side: "call" | "put";
  strike: number;
  bid: number | null;
  ask: number | null;
  mid: number | null;
  iv: number | null;
  delta: number | null;
  volume: number | null;
  interest: number | null;
  underlying: number | null;
  last: number | null;
};
type Fields = Record<string, unknown>;
type Snapshot = {
  latestQuote?: Fields;
  latestTrade?: Fields;
  greeks?: Fields;
  impliedVolatility?: unknown;
};
function contract(c: Fields): Contract[] {
  const bid = positive(c.bid),
    ask = positive(c.ask),
    at = stamp(c.at),
    strike = positive(c.strike);
  if (
    !at ||
    !strike ||
    !date.safeParse(c.expiry).success ||
    typeof c.expiry !== "string" ||
    (c.side !== "call" && c.side !== "put") ||
    !c.code ||
    (bid && ask && ask < bid)
  )
    return [];
  return [
    {
      code: String(c.code),
      expiry: c.expiry,
      at,
      side: c.side,
      strike,
      bid,
      ask,
      mid: bid && ask ? (bid + ask) / 2 : null,
      iv: numeric(c.iv),
      delta: numeric(c.delta),
      volume: numeric(c.volume),
      interest: numeric(c.interest),
      underlying: positive(c.underlying),
      last: positive(c.last),
    },
  ];
}
const required = <T>(rows: T[]) => {
  if (!rows.length) throw Error("No observations");
  return rows;
};
export function publicChain(
  x: {
    s: string;
    optionSymbol: string[];
    expiration: number[];
    side: string[];
    updated: number[];
    strike: number[];
  } & Partial<
    Record<
      | "bid"
      | "ask"
      | "iv"
      | "delta"
      | "volume"
      | "openInterest"
      | "last"
      | "underlyingPrice",
      unknown[]
    >
  >,
): Contract[] {
  if (x.s !== "ok" || !Array.isArray(x.optionSymbol))
    throw Error("Feed unavailable");
  return required(
    x.optionSymbol.flatMap((code: string, i: number) =>
      contract({
        code,
        expiry: day(Number(x.expiration[i]) * 1000),
        side: x.side[i],
        at: x.updated[i],
        strike: x.strike[i],
        bid: x.bid?.[i],
        ask: x.ask?.[i],
        iv: x.iv?.[i],
        delta: x.delta?.[i],
        volume: x.volume?.[i],
        interest: x.openInterest?.[i],
        last: x.last?.[i],
        underlying: x.underlyingPrice?.[i],
      }),
    ),
  );
}
export function alpacaChain(
  x: { snapshots?: Record<string, unknown> | null },
  spot: number | null,
) {
  return required(
    Object.entries(x.snapshots ?? {}).flatMap(([code, raw]) => {
      if (!raw || typeof raw !== "object") return [];
      const v = raw as Snapshot;
      const m = code.match(/^[A-Z.]+(\d{2})(\d{2})(\d{2})(C|P)(\d{8})$/);
      if (!m) return [];
      return contract({
        code,
        expiry: "20" + m[1] + "-" + m[2] + "-" + m[3],
        at: v.latestQuote?.t ?? v.latestTrade?.t,
        side: m[4] === "C" ? "call" : "put",
        strike: Number(m[5]) / 1000,
        bid: v.latestQuote?.bp,
        ask: v.latestQuote?.ap,
        iv: v.impliedVolatility,
        delta: v.greeks?.delta,
        underlying: spot,
        last: v.latestTrade?.p,
      });
    }),
  );
}
export function deribit(x: { result: Fields[] }): Contract[] {
  return required(
    x.result.flatMap((v) => {
      const m = String(v.instrument_name).match(
        /^BTC-(\d{1,2})([A-Z]{3})(\d{2})-(\d+)-(C|P)$/,
      );
      if (!m) return [];
      const month =
        "JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC".indexOf(m[2]) / 3 + 1;
      return contract({
        code: v.instrument_name,
        expiry:
          "20" +
          m[3] +
          "-" +
          String(month).padStart(2, "0") +
          "-" +
          m[1].padStart(2, "0"),
        at: v.creation_timestamp,
        side: m[5] === "C" ? "call" : "put",
        strike: m[4],
        bid: v.bid_price,
        ask: v.ask_price,
        iv: v.mark_iv == null ? null : Number(v.mark_iv) / 100,
        interest: v.open_interest,
        last: v.last,
        underlying: v.underlying_price,
        volume: v.volume,
      });
    }),
  );
}
export function candles(rows: Fields[]): Candle[] {
  const result = new Map<string, Candle>();
  for (const x of rows) {
    const d = String(x.day),
      open = positive(x.open),
      close = positive(x.close);
    if (open && close && date.safeParse(d).success && d <= day(Date.now())) {
      const high = positive(x.high),
        low = positive(x.low);
      const range =
        high &&
        low &&
        high >= Math.max(open, close) &&
        low <= Math.min(open, close)
          ? { high, low }
          : {};
      result.set(d, {
        day: d,
        open,
        close,
        ...range,
        volume: numeric(x.volume),
      });
    }
  }
  return required(
    [...result.values()].sort((a, b) => a.day.localeCompare(b.day)),
  ).slice(-250);
}
export function history(x: {
  s: string;
  t: number[];
  c: number[];
  o?: number[];
  h?: number[];
  l?: number[];
  v?: number[];
}) {
  if (x.s !== "ok") throw Error("History missing");
  return candles(
    x.t.map((t: number, i: number) => ({
      day: day(t * 1000),
      open: x.o?.[i],
      high: x.h?.[i],
      low: x.l?.[i],
      close: x.c[i],
      volume: x.v?.[i],
    })),
  );
}
export function filings(
  doc: {
    filings: {
      recent: Record<
        "primaryDocument" | "form" | "filingDate" | "accessionNumber",
        string[]
      >;
    };
  },
  cik: string,
) {
  const r = doc.filings.recent;
  return r.accessionNumber
    .flatMap((n: string, i: number) => {
      const f = r.primaryDocument[i],
        type = r.form[i],
        day = r.filingDate[i];
      if (
        !/^\d{10}-\d{2}-\d{6}$/.test(n) ||
        !/^[-\w.]+\.html?$/i.test(f) ||
        !date.safeParse(day).success ||
        !["10-Q", "10-K", "8-K", "20-F", "6-K"].includes(type)
      )
        return [];
      return [
        {
          day,
          type,
          url:
            "https://www.sec.gov/Archives/edgar/data/" +
            Number(cik) +
            "/" +
            n.replaceAll("-", "") +
            "/" +
            f,
        },
      ];
    })
    .slice(0, 5) as { day: string; type: string; url: string }[];
}
async function read(
  url: string,
  headers: Record<string, string> = {},
  timeout = 11000,
) {
  const c = new AbortController(),
    t = setTimeout(() => c.abort(), timeout);
  try {
    const res = await fetch(url, {
      ...(headers["APCA-API-KEY-ID"] ? { redirect: "manual" as const } : {}),
      signal: c.signal,
      headers: { Accept: "application/json", ...headers },
    });
    if (!res.ok) throw Error("HTTP " + res.status);
    const data = await res.text();
    if (data.length > 3000000) throw Error("Too many rows");
    return JSON.parse(data);
  } catch (e) {
    console.error(
      "Quote feed",
      new URL(url).hostname,
      e instanceof Error ? e.message.slice(0, 60) : "unavailable",
    );
    throw e;
  } finally {
    clearTimeout(t);
  }
}
function dolt(
  table: "ohlcv" | "option_chain",
  ticker: string,
  where: string,
  budget?: number,
) {
  if (!/^[A-Z]{1,5}$/.test(ticker)) throw Error();
  const repo = table === "ohlcv" ? "stocks" : "options";
  const q =
    "SELECT * FROM " +
    table +
    " WHERE act_symbol='" +
    ticker +
    "' AND " +
    where;
  return read(
    "https://www.dolthub.com/api/v1alpha1/post-no-preference/" +
      repo +
      "/master?q=" +
      encodeURIComponent(q).replaceAll("'", "%27"),
    {},
    budget ?? (table === "option_chain" ? 36000 : 29000),
  ).then((x) => required<Fields>(x.rows));
}
async function report(sym: string) {
  const cik = companies[sym];
  if (!cik) return [];
  return filings(
    await read(
      "https://data.sec.gov/submissions/CIK" + cik + ".json",
      {
        "User-Agent":
          "MyFinance personal research https://myfinance-wealth-studio.aryansaini2626.chatgpt.site",
      },
      5000,
    ),
    cik,
  );
}
export type QuoteResponse = {
  symbol: string;
  mode: string;
  source: string;
  chainSource: string;
  at: string | null;
  price: number | null;
  fetched: string;
  stock: Candle[];
  options: Contract[];
  filings: { day: string; type: string; url: string }[];
  warning: string[];
  connected: boolean;
};
const bars = new Map<string, { until: number; rows: Candle[] }>();
async function archive(sym: string, preview = false) {
  const found = bars.get(sym);
  if (found && found.until > Date.now()) return found.rows;
  const dates = Array.from(
    { length: 85 },
    (_, i) => new Date(Date.now() - 86400000 * (i + 1)),
  )
    .filter((d) => d.getUTCDay() > 0 && d.getUTCDay() < 6)
    .map((d) => "'" + day(+d) + "'");
  // Return a recent close promptly. Never let a one-bar preview fill
  // the history cache or prevent a later attempt on a holiday.
  if (preview) {
    const rows = await dolt(
      "ohlcv",
      sym,
      "date=" + dates[0] + " LIMIT 1",
      4500,
    );
    return candles(
      rows
        .filter((v) => v.act_symbol === sym && "'" + v.date + "'" === dates[0])
        .map((v) => ({ ...v, day: v.date })),
    );
  }
  const rows = await dolt(
    "ohlcv",
    sym,
    "date IN (" + dates.join(",") + ") LIMIT 65",
  ).catch(() => dolt("ohlcv", sym, "date=" + dates[0] + " LIMIT 1"));
  const result = candles(
    rows
      .filter((v) => v.act_symbol === sym)
      .map((v) => ({ ...v, day: v.date })),
  );

  if (bars.size > 30) bars.delete(bars.keys().next().value!);
  bars.set(sym, { until: Date.now() + 900000, rows: result });
  return result;
}
async function get(
  sym: string,
  mode: string,
  term: number,
  env: Secrets,
  stockOnly: boolean,
): Promise<QuoteResponse> {
  const out: QuoteResponse = {
    symbol: sym,
    mode,
    source: "",
    chainSource: "",
    at: null,
    price: null,
    fetched: new Date().toISOString(),
    stock: [],
    options: [],
    filings: [],
    warning: [],
    connected: !!(env.APCA_API_KEY_ID && env.APCA_API_SECRET_KEY),
  };
  const tasks: Promise<unknown>[] = [];
  if (sym === "BTC") {
    out.source = "Deribit · expiry-specific forward";
    out.chainSource = "Deribit · public snapshot";
    const [spot, chain] = await Promise.allSettled([
      read(
        "https://api.exchange.coinbase.com/products/BTC-USD/ticker",
        {},
        6500,
      ),
      read(
        "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option",
        {},
        6500,
      ).then(deribit),
    ]);
    if (
      spot.status === "fulfilled" &&
      stamp(spot.value.time) &&
      positive(spot.value.price)
    ) {
      out.source = "Coinbase Exchange · BTC-USD";
      out.at = stamp(spot.value.time);
      out.price = positive(spot.value.price);
    }
    if (chain.status === "fulfilled") out.options = chain.value;
    else
      out.warning.push(
        "Deribit options unavailable here. The spot quote is independent.",
      );
  } else {
    if (!stockOnly)
      tasks.push(
        report(sym)
          .then((x) => (out.filings = x))
          .catch(() => out.warning.push("Filing service unavailable.")),
      );
    const since = day(Date.now() - 260 * 86400000);
    if (mode === "alpaca") {
      const api = (s: string) =>
        read("https://data.alpaca.markets/" + s, {
          "APCA-API-KEY-ID": env.APCA_API_KEY_ID!,
          "APCA-API-SECRET-KEY": env.APCA_API_SECRET_KEY!,
        });
      out.source = "Alpaca · IEX last trade";
      out.chainSource =
        "Alpaca · indicative, modified quotes and delayed trades";
      tasks.push(
        api(
          "v2/stocks/" +
            sym +
            "/bars?timeframe=1Day&feed=iex&adjustment=split&start=" +
            since,
        )
          .then(
            (x) =>
              (out.stock = candles(
                x.bars.map((b: Fields & { t: string }) => ({
                  day: b.t.slice(0, 10),
                  open: b.o,
                  high: b.h,
                  low: b.l,
                  close: b.c,
                  volume: b.v,
                })),
              )),
          )
          .catch(() => out.warning.push("IEX history unavailable.")),
      );
      tasks.push(
        (async () => {
          const snap = await api("v2/stocks/" + sym + "/snapshot?feed=iex");
          out.price = positive(snap.latestTrade?.p);
          out.at = stamp(snap.latestTrade?.t) || null;
          const bounds = out.price
            ? "&strike_price_gte=" +
              (out.price * 0.8).toFixed(2) +
              "&strike_price_lte=" +
              (out.price * 1.2).toFixed(2)
            : "";
          const chain = await api(
            "v1beta1/options/snapshots/" +
              sym +
              "?feed=indicative&limit=1000&expiration_date_gte=" +
              day(Date.now() + 86400000) +
              bounds,
          );
          out.options = alpacaChain(chain, out.price);
        })().catch(() =>
          out.warning.push("Check Alpaca access or contract availability."),
        ),
      );
    } else if (sym === "AAPL") {
      out.source = "Market Data · historical daily";
      out.chainSource = "Market Data · historical chain";
      tasks.push(
        read(
          "https://api.marketdata.app/v1/stocks/candles/D/AAPL/?countback=180",
        )
          .then((x) => (out.stock = history(x)))
          .catch(() => out.warning.push("Daily prices unavailable.")),
      );
      tasks.push(
        read(
          "https://api.marketdata.app/v1/options/chain/AAPL/?dte=" +
            term +
            "&strikeLimit=48",
        )
          .then((x) => (out.options = publicChain(x)))
          .catch(() => out.warning.push("Historical chain unavailable.")),
      );
    } else {
      out.source = "DoltHub · daily archive";
      out.chainSource = "DoltHub · archived options";
      tasks.push(
        (async () => {
          out.stock = await archive(sym, stockOnly);
          if (stockOnly) return;
          const last = out.stock.at(-1)!;
          const expiry = Array.from(
            { length: 49 },
            (_, i) => new Date(Date.parse(last.day) + (i + 10) * 86400000),
          ).find(
            (d) =>
              d.getUTCDay() === 5 &&
              d.getUTCDate() >= 15 &&
              d.getUTCDate() <= 21,
          )!;
          const chain = await dolt(
            "option_chain",
            sym,
            "date='" +
              last.day +
              "' AND expiration='" +
              day(+expiry) +
              "' LIMIT 750",
          );
          out.options = required(
            chain
              .filter((v) => v.act_symbol === sym && v.date === last.day)
              .flatMap((v) =>
                contract({
                  code:
                    sym +
                    " " +
                    v.expiration +
                    " " +
                    v.call_put +
                    " " +
                    v.strike,
                  at: v.date,
                  expiry: v.expiration,
                  side: String(v.call_put).toLowerCase(),
                  strike: v.strike,
                  bid: v.bid,
                  ask: v.ask,
                  delta: v.delta,
                  iv: v.vol,
                  underlying: last.close,
                }),
              ),
          );
        })().catch(() =>
          out.warning.push(
            "Archive incomplete or unavailable for this symbol.",
          ),
        ),
      );
    }
    await Promise.all(tasks);
    const last = out.stock.at(-1);
    if (!out.price && last) {
      out.price = last.close;
      out.at = last.day;
      if (mode === "alpaca") out.source = "Alpaca · daily IEX bar";
    }
  }
  return out;
}
const cache = new Map<
  string,
  { expires: number; value: Promise<QuoteResponse> }
>();
export async function market(u: URL, env: Secrets) {
  const symbol = (u.searchParams.get("symbol") ?? "AAPL").toUpperCase();
  const term = Number(u.searchParams.get("term") ?? 30);
  const mode = u.searchParams.get("mode") ?? "public";
  const reply = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (
    !/^[A-Z]{1,5}$/.test(symbol) ||
    ![30, 60, 90].includes(term) ||
    !["public", "alpaca"].includes(mode)
  )
    return reply(
      { error: { message: "Use a US ticker with up to five letters." } },
      400,
    );
  if (mode === "alpaca" && !(env.APCA_API_KEY_ID && env.APCA_API_SECRET_KEY))
    return reply(
      {
        error: { message: "Paper market data credentials are not configured." },
      },
      409,
    );
  const stockOnly = u.searchParams.get("part") === "stock";
  const key = symbol + ":" + term + ":" + mode + ":" + stockOnly;
  let hit = cache.get(key);
  if (!hit || hit.expires < Date.now()) {
    if (cache.size >= 22) cache.delete(cache.keys().next().value!);
    hit = {
      expires:
        Date.now() + (symbol === "BTC" || mode === "alpaca" ? 30000 : 900000),
      value: get(symbol, mode, term, env, stockOnly),
    };
    cache.set(key, hit);
  }
  try {
    const result = await hit.value;
    if (result.warning.length && symbol !== "BTC") cache.delete(key);
    if (!result.stock.length && !result.options.length && !result.price) {
      cache.delete(key);
      if (!result.filings.length) throw Error();
    }
    return reply(result);
  } catch {
    cache.delete(key);
    return reply(
      {
        error: {
          message: "No verified prices returned. Try again or choose AAPL.",
        },
      },
      503,
    );
  }
}
