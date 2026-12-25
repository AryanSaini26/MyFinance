// Only full UTC days enter a run. A late, stale or partial tape must not
// silently turn into a synthetic one.
export const symbols = { BTC: "XBTUSD", ETH: "ETHUSD" };
export function closingPrices(raw, symbol, now = Date.now()) {
  if (!Object.hasOwn(symbols, symbol) || raw?.error?.length !== 0)
    throw Error("Provider unavailable");
  const code = symbol === "BTC" ? "XXBTZUSD" : "XETHZUSD";
  const list = raw.result?.[code] ?? raw.result?.[symbols[symbol]];
  if (!Array.isArray(list) || list.length < 205)
    throw Error("Insufficient history");
  const today = Math.floor(now / 86400000) * 86400;
  if (list.at(-1)?.[0] !== today) throw Error("Last interval is stale");
  return list.slice(-205, -1).map((row, index) => {
    const t = today - (204 - index) * 86400,
      p = Number(row[4]);
    if (
      row[0] !== t ||
      !Number.isFinite(p) ||
      p <= 0 ||
      p > 1e8 ||
      !Number.isFinite(Number(row[2])) ||
      !Number.isFinite(Number(row[3])) ||
      p < Number(row[3]) ||
      p > Number(row[2])
    )
      throw Error("Invalid daily close");
    return { d: new Date(t * 1000).toISOString().slice(0, 10), p };
  });
}
export function trendChoices(tape, count) {
  let mask = 0;
  for (let i = 0; i < count; i++) {
    const end = 84 + 20 * i,
      seen = tape.slice(end - 21, end);
    if (seen.at(-1).p * 21 > seen.reduce((sum, r) => sum + r.p, 0) + 1e-8)
      mask += 2 ** i;
  }
  return mask;
}
