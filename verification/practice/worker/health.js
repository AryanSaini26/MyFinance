import { watchStatus } from "./watch.js";
const block = 900000;
// Bounded route labels only. No IP, URL, ticker, owner or request payload.
export async function measure(route, work, env, ctx) {
  const start = Date.now();
  let response;
  try {
    response = await work();
  } catch {
    response = Response.json(
      { error: "Service unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const ms = Math.max(0, Date.now() - start),
    bucket = Math.floor(start / block);
  if (ctx?.waitUntil) {
    const record = async () => {
      await env.DB.prepare(
        "INSERT INTO practice_health(bucket,route,hits,failures,slow,elapsed) VALUES (?,?,1,?,?,?) ON CONFLICT(bucket,route) DO UPDATE SET hits=hits+1, failures=failures+excluded.failures, slow=slow+excluded.slow, elapsed=elapsed+excluded.elapsed",
      )
        .bind(bucket, route, +(response.status >= 500), +(ms >= 2000), ms)
        .run();
      if (Math.random() < 0.03)
        await env.DB.prepare("DELETE FROM practice_health WHERE bucket<?")
          .bind(bucket - 96)
          .run();
    };
    ctx.waitUntil(
      record().catch(() => console.warn("Aggregate monitor write failed")),
    );
  }
  if (response.status >= 500)
    console.warn("Practice service error", route, response.status);
  return response;
}
export async function health(r, env) {
  const headers = { "Cache-Control": "no-store" };
  if (r.method !== "GET") return new Response(null, { status: 405 });
  try {
    const bucket = Math.floor(Date.now() / block);
    const { results } = await env.DB.prepare(
      "SELECT route, SUM(hits) AS requests, SUM(failures) AS errors, SUM(slow) AS slow, ROUND(SUM(elapsed)*1.0/SUM(hits)) AS meanMs, MAX(bucket) AS latest FROM practice_health WHERE bucket>=? GROUP BY route",
    )
      .bind(bucket - 95)
      .all();
    return Response.json(
      {
        watch: await watchStatus(env),
        routes: results,
        at: Date.now(),
        store: "reachable",
      },
      { headers },
    );
  } catch {
    return Response.json({ store: "unavailable" }, { status: 503, headers });
  }
}
