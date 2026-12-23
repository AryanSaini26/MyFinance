import { date } from "./validation";
async function read(url: string) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), 7500);
  let r: Response;
  try {
    r = await fetch(url, {
      signal: c.signal,
      headers: {
        Accept: url.includes("feed/")
          ? "application/rss+xml,application/xml,text/xml"
          : "application/json",
      },
    });
  } finally {
    clearTimeout(timer);
  }
  if (!r.ok) throw Error("HTTP " + r.status);
  const t = await r.text();
  if (t.length > 750000) throw Error("Oversize response");
  return t;
}
async function bank(code: "V39079" | "FXUSDCAD") {
  const raw = JSON.parse(
    await read(
      "https://www.bankofcanada.ca/valet/observations/" +
        code +
        "/json?recent=" +
        (code === "V39079" ? 15 : 250),
    ),
  );
  const obs = raw.observations.map(
    (o: { d: string } & Record<string, unknown>) => ({
      date: o.d,
      value: Number((o[code] as { v?: unknown } | undefined)?.v ?? NaN),
    }),
  );
  return series(code, "Bank of Canada", obs);
}
function series(
  code: string,
  source: string,
  obs: { date: string; value: number }[],
) {
  const observations = obs
    .filter(
      (x) =>
        date.safeParse(x.date).success &&
        Number.isFinite(x.value) &&
        (code !== "FXUSDCAD" || x.value > 0),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 250);
  if (!observations.length) throw Error("Missing data");
  return { code, source, observations };
}
async function fx() {
  const from = new Date(Date.now() - 320 * 86400000).toISOString().slice(0, 10);
  const rows = JSON.parse(
    await read(
      "https://api.frankfurter.dev/v2/rates?base=USD&quotes=CAD&from=" + from,
    ),
  );
  return series(
    "FXUSDCAD",
    "Frankfurter",
    rows
      .filter(
        (x: { base: string; quote: string }) =>
          x.base === "USD" && x.quote === "CAD",
      )
      .map((x: { date: string; rate: unknown }) => ({
        date: x.date,
        value: Number(x.rate),
      })),
  );
}
function official(value: string) {
  try {
    const u = new URL(value.trim(), "https://www.bankofcanada.ca");
    return u.origin === "https://www.bankofcanada.ca" &&
      !u.username &&
      !u.password &&
      /^\/20\d\d\/\d\d\/[a-z0-9_%-]+\/?$/i.test(u.pathname)
      ? u.origin + u.pathname
      : null;
  } catch {
    return null;
  }
}
function clean(value: string) {
  return value
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^>]*>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&#8217;", "’")
    .replaceAll("&#8211;", "–")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}
export function readPress(text: string) {
  const rows: { url: string; title: string; published: string }[] = [];
  const add = (url: string, title: string, day: string) => {
    const link = official(clean(url)),
      date = Date.parse(day),
      name = clean(title);
    if (
      name &&
      link &&
      Number.isFinite(date) &&
      !rows.some((x) => x.url === link)
    )
      rows.push({
        title: name,
        url: link,
        published: new Date(date).toISOString().slice(0, 10),
      });
  };
  for (const item of text.split(/<(?:item|entry)\b[^>]*>/i).slice(1, 12)) {
    const title = item.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const url =
      item.match(/<link\s*>([\s\S]*?)<\/link>/i)?.[1] ??
      item.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ??
      item.match(/<guid[^>]*>([^<]+)</i)?.[1] ??
      "";
    const day =
      item.match(
        /<(?:pubDate|published|updated|dc:date)[^>]*>\s*([^<]+)/i,
      )?.[1] ?? "";
    add(url, title, day);
  }
  if (!rows.length)
    for (const m of text.matchAll(
      /<a\b[^>]*\bhref=["']([^"']*\/20\d\d\/\d\d\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    )) {
      const d = m[1].match(
        /\/(20\d{2})\/(\d\d)\/(?:fad-)?press-release-(20\d\d)-(\d\d)-(\d\d)/,
      );
      if (d) add(m[1], m[2], d[3] + "-" + d[4] + "-" + d[5]);
    }
  return rows.slice(0, 6);
}
async function releases() {
  for (const url of [
    "https://www.bankofcanada.ca/content_type/press-releases/feed/",
    "https://www.bankofcanada.ca/press/press-releases/",
    "https://www.bankofcanada.ca/utility/news/feed/",
  ]) {
    try {
      const x = readPress(await read(url));
      if (x.length) return x;
    } catch {}
  }
  return [];
}
async function single() {
  const x = JSON.parse(
    await read("https://api.frankfurter.dev/v2/rate/USD/CAD"),
  );
  if (x.base !== "USD" || x.quote !== "CAD") throw Error("Invalid currency");
  return series("FXUSDCAD", "Frankfurter", [{ date: x.date, value: x.rate }]);
}
export async function fetchFeed() {
  const failures: string[] = [];
  function report(tag: string, e: unknown) {
    const reason = e instanceof Error ? e.message.slice(0, 95) : "unavailable";
    failures.push(tag + " · " + reason);
  }
  const [rate, dollar, press] = await Promise.all([
    bank("V39079").catch((e) => {
      report("Policy rate", e);
      return null;
    }),
    bank("FXUSDCAD")
      .catch((e) => {
        report("Bank of Canada", e);
        return fx();
      })
      .catch((e) => {
        report("Daily series", e);
        return single();
      })
      .catch((e) => {
        report("Latest FX", e);
        return null;
      }),
    releases().catch((e) => {
      report("Releases", e);
      return [];
    }),
  ]);
  return {
    asOf: new Date().toISOString(),
    data: [rate, dollar].filter(Boolean),
    press,
    failures,
  };
}
let last: Awaited<ReturnType<typeof fetchFeed>> | undefined;
export async function feed() {
  if (last && Date.now() - Date.parse(last.asOf) < 900000) return last;
  const f = await fetchFeed();
  if (f.data.length) last = f;
  if (!f.data.length && !f.press.length) throw Error("Unavailable");
  return f;
}
