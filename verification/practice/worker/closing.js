import { symbols, closingPrices } from "../public/myfinance/closes.mjs";
const recent = new Map();
export async function dailyCloses(request, symbol) {
  if (request.method !== "GET" || !Object.hasOwn(symbols, symbol))
    return new Response(null, { status: 404 });
  const day = Math.floor(Date.now() / 86400000);
  let entry = recent.get(symbol);
  try {
    if (!entry || entry.day !== day) {
      const source = await fetch(
        "https://api.kraken.com/0/public/OHLC?pair=" +
          symbols[symbol] +
          "&interval=1440",
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(6500),
          redirect: "error",
        },
      );
      if (!source.ok) throw Error();
      const data = closingPrices(await source.json(), symbol);
      entry = { day, data };
      recent.set(symbol, entry);
    }
    return Response.json(
      { symbol, source: "Kraken", rows: entry.data },
      {
        headers: {
          "Cache-Control":
            "public, max-age=" +
            Math.min(1800, 86400 - (Math.floor(Date.now() / 1000) % 86400)),
        },
      },
    );
  } catch {
    return Response.json(
      { error: "Daily series unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
