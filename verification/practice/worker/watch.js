import { match, open } from "../public/myfinance/orders.mjs";
import { book } from "./market.js";

// No user-selected inputs or account identifiers in the public monitor.
const cadence = 60000;
export const due = (state, now = Date.now()) =>
  state.orders?.some(open) ? now : 0;
export async function sweep(env, getBook = book, now = Date.now) {
  const db = (sql, ...args) => env.DB.prepare(sql).bind(...args);
  const t = now();
  const lease = await db(
    `INSERT INTO practice_watch(id,lease) VALUES(1,?)
 ON CONFLICT(id) DO UPDATE SET lease=excluded.lease
 WHERE practice_watch.lease<=? RETURNING lease`,
    t + cadence,
    t,
  ).first();
  if (!lease) return;
  let failed = false;
  try {
    const { results } = await db(
      "SELECT owner,state,revision FROM practice_accounts WHERE next_check>0 AND next_check<=? ORDER BY next_check LIMIT 6",
      t,
    ).all();
    const books = new Map();
    // Read once per venue and instrument, share observations across independent simulations.
    const jobs = results.map((row) => {
      const state = JSON.parse(row.state);
      const keys = new Set();
      for (const o of state.orders || [])
        if (open(o) && o.expires > t) {
          const key = o.source + ":" + o.symbol;
          keys.add(key);
          if (!books.has(key))
            books.set(
              key,
              Promise.resolve()
                .then(() => getBook(o.symbol, o.source))
                .catch(() => {
                  failed = true;
                  return null;
                }),
            );
        }
      return { row, state, keys };
    });
    await Promise.all(books.values());
    for (const { row, state, keys } of jobs) {
      const at = now();
      let next = match(state, null, at);
      for (const key of keys) next = match(next, await books.get(key), at);
      // Never overwrite a concurrent cancellation, expiry, account edit or foreground fill.
      const tail = [due(next, at + cadence), row.owner, row.revision];
      if (next === state)
        await db(
          "UPDATE practice_accounts SET next_check=? WHERE owner=? AND revision=?",
          ...tail,
        ).run();
      else
        await db(
          "UPDATE practice_accounts SET state=?,revision=?,next_check=? WHERE owner=? AND revision=?",
          JSON.stringify(next),
          crypto.randomUUID(),
          ...tail,
        ).run();
    }
    const backlog = await db(
      "SELECT 1 AS lagging FROM practice_accounts WHERE next_check>0 AND next_check<? LIMIT 1",
      t - 1800000,
    ).first();
    failed ||= !!backlog;
  } catch {
    failed = true;
  }
  const end = now();
  await db(
    `UPDATE practice_watch SET beat=?,
   failures=CASE WHEN ? THEN failures+1 ELSE 0 END,
   incident=CASE WHEN ? AND failures>=1 AND incident=0 THEN ? WHEN ? THEN incident ELSE 0 END,
   recovered=CASE WHEN ?=0 AND incident>0 THEN ? ELSE recovered END
   WHERE id=1 AND lease=?`,
    end,
    +failed,
    +failed,
    end,
    +failed,
    +failed,
    end,
    lease.lease,
  ).run();
}
let next = 0;
export function onTraffic(env, ctx) {
  if (!ctx?.waitUntil || Date.now() < next) return;
  next = Date.now() + cadence;
  ctx.waitUntil(
    sweep(env).catch(() => console.warn("Practice heartbeat unavailable")),
  );
}
export async function watchStatus(env) {
  const { results } = await env.DB.prepare(
    "SELECT beat,incident,recovered FROM practice_watch WHERE id=?",
  )
    .bind(1)
    .all();
  const w = results[0] || { beat: 0, incident: 0, recovered: 0 };
  return {
    ...w,
    status: !w.beat
      ? "starting"
      : w.incident
        ? "degraded"
        : Date.now() - w.beat > 1800000
          ? "delayed"
          : "healthy",
  };
}
