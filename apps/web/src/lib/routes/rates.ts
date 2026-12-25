import { z } from "zod";
import { date } from "../validation";
import { ApiError } from "../errors";
import { ok } from "./shared";
const quote = z.object({
  v: z
    .string()
    .regex(/^-?\d+(\.\d+)?$/)
    .max(20),
});
const series = z.object({
  observations: z
    .array(
      z.object({ d: date, V39079: quote.nullish(), FXUSDCAD: quote.nullish() }),
    )
    .min(1)
    .max(40),
});
export function readObservations(raw: unknown) {
  const rows = series
    .parse(raw)
    .observations.sort((a, b) => b.d.localeCompare(a.d));
  return (["V39079", "FXUSDCAD"] as const).map((code) => {
    const observations = rows
      .filter((x) => x[code])
      .map((x) => ({ date: x.d, value: Number(x[code]!.v) }));
    if (!observations.length) throw Error("Missing observation");
    return { code, observations };
  });
}
export function readPress(text: string) {
  return text
    .split(/<item\b[^>]*>/i)
    .slice(1, 7)
    .flatMap((s) => {
      const title = s
        .match(/<title>([\s\S]*?)<\/title>/i)?.[1]
        ?.replace(/<!\[CDATA\[|\]\]>/g, "")
        .replaceAll("&amp;", "&")
        .trim()
        .slice(0, 260);
      const url = s.match(
        /<link>(https:\/\/www\.bankofcanada\.ca\/[a-zA-Z0-9_/-]+)<\/link>/i,
      )?.[1];
      const published = s.match(/<pubDate>([^<]+)<\/pubDate>/i)?.[1];
      return title && url && published && Number.isFinite(Date.parse(published))
        ? [{ title, url, published }]
        : [];
    });
}
async function get(path: string) {
  const r = await fetch("https://www.bankofcanada.ca/" + path, {
    signal: AbortSignal.timeout(5000),
    redirect: "error",
    cache: "no-store",
  });
  if (!r.ok || !r.body) throw Error("Unavailable");
  const reader = r.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    size = 0;
  while (true) {
    const x = await reader.read();
    if (x.done) return text + decoder.decode();
    size += x.value.length;
    if (size > 750000) {
      await reader.cancel();
      throw Error("Large response");
    }
    text += decoder.decode(x.value, { stream: true });
  }
}
async function read() {
  const [data, press] = await Promise.all([
    get("valet/observations/V39079,FXUSDCAD/json?recent=15")
      .then((x) => readObservations(JSON.parse(x)))
      .catch(() => null),
    get("content_type/press-releases/feed/")
      .then(readPress)
      .catch(() => []),
  ]);
  if (!data && !press.length) throw Error("No data");
  return { data, press, asOf: new Date().toISOString() };
}
let flight: ReturnType<typeof read> | undefined,
  until = 0;
export async function rates() {
  if (!flight || Date.now() > until) {
    until = Date.now() + 900000;
    flight = read();
  }
  const request = flight;
  try {
    return ok(await request);
  } catch {
    if (flight === request) flight = undefined;
    throw new ApiError(
      503,
      "UPSTREAM",
      "Bank of Canada feed unavailable. Please retry later.",
    );
  }
}
