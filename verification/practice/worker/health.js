import { watchStatus } from "./watch.js";
import { apply, blank, kinds } from "../public/myfinance/ledger.mjs";
const block = 900000;
const limits = [25, 50, 100, 200, 400, 800, 1500, 2500, 5000, 10000];

// Use the production reducer with an isolated month. Never read a user's ledger.
function replayCheck() {
  try {
    const month = "2026-01";
    const plan = apply(blank(), { type: "plan", month, income: 10000, goal: 0, limits: kinds.map(() => 0) });
    const expense = { type: "expense", month, day: month + "-02", kind: 1,
      amount: 125, id: "00000000-0000-4000-a000-000000000001" };
    const first = apply(plan, expense);
    const rows = apply(first, expense).months[month].expenses;
    return rows.length === 1 && rows[0].id === expense.id && rows[0].amount === expense.amount;
  } catch {
    return false;
  }
}

function summarize(rows) {
  const histograms = new Map(), routes = [];
  for (const row of rows) {
    if (!row.route.startsWith("ms:")) {
      routes.push(row);
      continue;
    }
    const [, route, i] = row.route.split(":");
    if (!histograms.has(route)) histograms.set(route, new Array(limits.length + 1).fill(0));
    histograms.get(route)[Number(i)] = row.requests;
  }
  return routes.map((row) => {
    const bins = histograms.get(row.route) || [];
    const samples = bins.reduce((a, b) => a + b, 0);
    let rank = Math.ceil(0.95 * samples);
    const index = bins.findIndex((n) => (rank -= n) <= 0);
    return { ...row, samples, p95UpperMs: limits[index] ?? null };
  });
}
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
      const index = limits.findIndex((limit) => ms <= limit);
      const bin = `ms:${route}:${index < 0 ? limits.length : index}`;
      await env.DB.prepare(
        "INSERT INTO practice_health(bucket,route,hits,failures,slow,elapsed) VALUES (?,?,1,?,?,?),(?,?,1,0,0,0) ON CONFLICT(bucket,route) DO UPDATE SET hits=hits+1, failures=failures+excluded.failures, slow=slow+excluded.slow, elapsed=elapsed+excluded.elapsed",
      )
        .bind(bucket, route, +(response.status >= 500), +(ms >= 2000), ms, bucket, bin)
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
export async function health(r, env, revision = null) {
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
        routes: summarize(results),
        revision,
        replayOK: replayCheck(),
        at: Date.now(),
        store: "reachable",
      },
      { headers },
    );
  } catch {
    return Response.json({ store: "unavailable" }, { status: 503, headers });
  }
}
