import type { QuoteResponse } from "./quotes";
// Reserve a bounded namespace for 11 public delayed instruments. Never cache
// personalized data, third-party credentials, paper quotes, or free-form symbols.
const instruments = new Set([
  "MSFT",
  "NVDA",
  "AMZN",
  "GOOG",
  "GOOGL",
  "META",
  "TSLA",
  "AMD",
  "NFLX",
  "QQQ",
  "SPY",
]);
export async function archived(
  u: URL,
  db: D1Database | undefined,
  read: () => Promise<Response>,
) {
  const symbol = (u.searchParams.get("symbol") ?? "").toUpperCase(),
    term = Number(u.searchParams.get("term") ?? 30);
  if (
    !db ||
    !instruments.has(symbol) ||
    (u.searchParams.get("mode") ?? "public") !== "public" ||
    ![30, 60, 90].includes(term)
  )
    return read();
  const stockOnly = u.searchParams.get("part") === "stock";
  const reply = (x: QuoteResponse, message?: string) =>
    Response.json(
      {
        ...x,
        options: stockOnly ? [] : x.options,
        warning: message ? [message, ...x.warning] : x.warning,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  const prior = await db
    .prepare(
      "SELECT data FROM records WHERE owner='public-archive' AND currency='USD' AND kind=?",
    )
    .bind(symbol)
    .first<{ data: string }>()
    .catch(() => null);
  let old: QuoteResponse | undefined;
  try {
    if (prior) old = JSON.parse(prior.data);
  } catch {}
  if (
    old?.symbol !== symbol ||
    old.mode !== "public" ||
    Date.now() - Date.parse(old.fetched) > 7 * 86400000
  )
    old = undefined;
  if (old && Date.now() - Date.parse(old.fetched) < 900000) return reply(old);
  const fresh = await read();
  const x = fresh.ok ? ((await fresh.clone().json()) as QuoteResponse) : null;
  if (
    x &&
    x.symbol === symbol &&
    x.stock.length &&
    x.options.length &&
    x.mode === "public" &&
    x.source.startsWith("DoltHub")
  ) {
    const data = JSON.stringify({ ...x, connected: false });
    if (data.length < 400000)
      await db
        .prepare(
          "INSERT INTO records(owner,currency,kind,version,data,created) VALUES ('public-archive','USD',?,1,?,?) ON CONFLICT(owner,currency,kind) DO UPDATE SET data=excluded.data,created=excluded.created,version=records.version+1 WHERE excluded.created>records.created",
        )
        .bind(symbol, data, x.fetched)
        .run()
        .catch(() => null);
    return fresh;
  }
  if (old && (!x?.stock.length || (!stockOnly && !x.options.length))) {
    if (x?.stock.length && x.at && x.at > String(old.at))
      return reply(
        { ...x, options: old.options },
        "Options unavailable upstream. Showing an older chain with its own date and underlying.",
      );
    return reply(
      old,
      "Archive unreachable. Showing the last complete snapshot from " +
        old.fetched.slice(0, 16).replace("T", " ") +
        " UTC.",
    );
  }
  return fresh;
}
