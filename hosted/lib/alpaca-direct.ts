// Transient credentials are never included in the quote model or sent to MyFinance.
import { z } from "zod/v4";
import { alpacaChain, candles, type QuoteResponse } from "./quotes";
export type Pair = { id: string; secret: string };
export const accepts = (p: Pair) =>
  /^PK[A-Za-z0-9]{8,64}$/.test(p.id) &&
  /^[A-Za-z0-9_+\/=-]{16,128}$/.test(p.secret);
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const responseShape = z.object({
  is_open: z.boolean().optional(),
  latestTrade: z.object({ p: z.number().positive(), t: z.string() }).nullish(),
  dailyBar: z.object({ c: z.number() }).nullish(),
  bars: z
    .array(
      z.object({
        t: z.string(),
        o: z.number(),
        h: z.number().optional(),
        l: z.number().optional(),
        c: z.number(),
        v: z.number(),
      }),
    )
    .nullish(),
  snapshots: z.record(z.string(), z.unknown()).nullish(),
  next_page_token: z.string().nullish(),
});
async function read(path: string, p: Pair, signal: AbortSignal) {
  if (!accepts(p))
    throw Error("Use a paper Key ID starting with PK and its matching secret.");
  const response = await fetch(
    path === "clock"
      ? "https://paper-api.alpaca.markets/v2/clock"
      : "https://data.alpaca.markets/" + path,
    {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(13000)]),
      headers: { "APCA-API-KEY-ID": p.id, "APCA-API-SECRET-KEY": p.secret },
    },
  );
  if (!response.ok)
    throw Error(
      response.status === 401
        ? "Paper credentials rejected. Check the key pair."
        : response.status === 403
          ? "Alpaca denied this feed. Check your paper account permissions."
          : response.status === 429
            ? "Alpaca request limit reached. Wait a minute."
            : "Alpaca data request failed.",
    );
  const result = responseShape.safeParse(await response.json());
  if (!result.success) throw Error("Unexpected Alpaca data format.");
  return result.data;
}
export async function verify(p: Pair, signal: AbortSignal) {
  const r = await read("clock", p, signal);
  if (typeof r.is_open !== "boolean") throw Error("No paper clock response.");
  const snap = await read("v2/stocks/AAPL/snapshot?feed=iex", p, signal);
  if (!((snap.latestTrade?.p ?? 0) > 0 || (snap.dailyBar?.c ?? 0) > 0))
    throw Error("No Apple IEX data returned.");
  return r.is_open as boolean;
}
export async function direct(
  p: Pair,
  symbol: string,
  signal: AbortSignal,
): Promise<QuoteResponse> {
  if (!/^[A-Z]{1,5}$/.test(symbol)) throw Error("Invalid ticker.");
  const now = Date.now(),
    warning: string[] = [];
  const [snap, bars] = await Promise.all([
    read("v2/stocks/" + symbol + "/snapshot?feed=iex", p, signal),
    read(
      "v2/stocks/" +
        symbol +
        "/bars?feed=iex&timeframe=1Day&adjustment=split&start=" +
        day(now - 260 * 86400000),
      p,
      signal,
    ).catch(() => null),
  ]);
  const stock = bars?.bars?.length
    ? candles(
        bars.bars.map((v) => ({
          day: v.t.slice(0, 10),
          open: v.o,
          high: v.h,
          low: v.l,
          close: v.c,
          volume: v.v,
        })),
      )
    : [];
  if (!stock.length) warning.push("No daily history returned.");
  const last = snap.latestTrade;
  const recent = last && last.p > 0 && Date.parse(last.t) <= Date.now() + 60000;
  const price = recent ? Number(last.p) : stock.at(-1)?.close;
  if (!price) throw Error("No verified IEX price for this symbol.");
  const at = recent ? new Date(last.t).toISOString() : stock.at(-1)!.day;
  const bounds =
    "&strike_price_gte=" +
    (price * 0.8).toFixed(2) +
    "&strike_price_lte=" +
    (price * 1.2).toFixed(2);
  const url =
    "v1beta1/options/snapshots/" +
    symbol +
    "?feed=indicative&limit=1000&expiration_date_gte=" +
    day(now) +
    bounds;
  const options: QuoteResponse["options"] = [];
  try {
    let cursor = "";
    for (let n = 0; n < 3; n++) {
      const page = await read(
        url + (cursor ? "&page_token=" + encodeURIComponent(cursor) : ""),
        p,
        signal,
      );
      if (Object.keys(page.snapshots ?? {}).length)
        options.push(...alpacaChain(page, price));
      cursor = page.next_page_token ?? "";
      if (!cursor) break;
    }
    if (cursor) warning.push("Showing the first 3 pages of contracts.");
  } catch {
    warning.push("The indicative options request did not complete.");
  }
  if (!options.length)
    warning.push("No indicative contracts returned for this ticker.");
  return {
    symbol,
    mode: "alpaca",
    source: recent ? "Alpaca · IEX last trade" : "Alpaca · daily IEX bar",
    chainSource: "Alpaca · indicative, modified quotes and delayed trades",
    at,
    price,
    stock,
    options,
    filings: [],
    connected: true,
    warning,
    fetched: new Date().toISOString(),
  };
}
export type Tick = { price: number; at: string };
export function listen(
  pair: Pair,
  symbol: string,
  report: (message: string) => void,
  update: (t: Tick) => void,
) {
  if (!accepts(pair) || !/^[A-Z]{1,5}$/.test(symbol))
    throw Error("Check credentials and symbol.");
  let done = false,
    authenticated = false,
    subscribed = false,
    last = 0;
  let stale: ReturnType<typeof setTimeout> | undefined;

  const ws = new WebSocket("wss://stream.data.alpaca.markets/v2/iex");
  report("Opening IEX stream…");
  const timer = setTimeout(() => {
    if (!done) {
      report("Stream timed out. Refresh for a snapshot.");
      ws.close();
    }
  }, 15000);
  ws.onmessage = (e) => {
    if (done) return;
    try {
      for (const event of JSON.parse(e.data)) {
        if (event.T === "success" && event.msg === "connected")
          ws.send(
            JSON.stringify({
              action: "auth",
              key: pair.id,
              secret: pair.secret,
            }),
          );
        if (event.T === "success" && event.msg === "authenticated") {
          authenticated = true;
          ws.send(JSON.stringify({ action: "subscribe", trades: [symbol] }));
        }
        if (
          authenticated &&
          event.T === "subscription" &&
          event.trades?.includes(symbol)
        ) {
          subscribed = true;
          clearTimeout(timer);
          report("IEX subscribed · waiting for a trade");
        }
        if (event.T === "error") {
          report("Stream unavailable. Close other Alpaca streams and retry.");
          ws.close();
        }
        if (
          subscribed &&
          event.T === "t" &&
          event.S === symbol &&
          Number.isFinite(event.p) &&
          event.p > 0 &&
          typeof event.t === "string" &&
          /(?:Z|[+-]\d\d:\d\d)$/i.test(event.t) &&
          Date.parse(event.t) >= last &&
          Date.parse(event.t) >= Date.now() - 15000 &&
          Date.parse(event.t) <= Date.now() + 2000
        ) {
          last = Date.parse(event.t);
          clearTimeout(stale);
          stale = setTimeout(
            () => {
              if (!done) report("No recent IEX trade · last price is stale");
            },
            Math.max(0, last + 15000 - Date.now()),
          );
          update({ price: event.p, at: new Date(event.t).toISOString() });
          report("IEX trade received");
        }
      }
    } catch {
      ws.close();
    }
  };
  ws.onclose = () => {
    clearTimeout(stale);
    clearTimeout(timer);
    if (!done)
      report("Stream closed. Snapshots remain available. Reconnect to retry.");
  };
  return () => {
    done = true;
    clearTimeout(stale);
    clearTimeout(timer);
    ws.close();
  };
}
