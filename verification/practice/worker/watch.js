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
 WHERE practice_watch.lease<=? RETURNING lease,beat`,
    t + cadence,
    t,
  ).first();
  if (!lease) return;
  let failed = false;
  const stats = {
    checked: 0,
    quotes: 0,
    pages: 0,
    changed: 0,
    waiting: 0,
    oldestMs: 0,
  };
  // One minute of work per tick. Accumulate a bounded allowance during quiet
  // periods, then catch up without growing memory with the entire backlog.
  let budget = Math.min(
    100,
    24 * (lease.beat ? Math.max(1, Math.floor((t - lease.beat) / cadence)) : 1),
  );
  try {
    const books = new Map();
    // Each page releases its account snapshots before fetching the next.
    // Cache one fresh observation per market, never across customer portfolios.
    while (stats.checked < budget && now() - t < 13000) {
      const limit = Math.min(8, budget - stats.checked);
      const { results } = await db(
        "SELECT owner,state,revision,next_check FROM practice_accounts WHERE next_check>0 AND next_check<=? ORDER BY next_check,owner LIMIT ?",
        t,
        limit,
      ).all();
      if (!results.length) break;
      if (!lease.beat && !stats.pages) {
        // On the first ever sweep use actual queue age, not a guessed prior heartbeat.
        budget = Math.min(
          100,
          24 * Math.max(1, Math.floor((t - results[0].next_check) / cadence)),
        );
      }
      stats.pages++;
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
                  .then(() => {
                    stats.quotes++;
                    return getBook(o.symbol, o.source);
                  })
                  .catch(() => {
                    failed = true;
                    return null;
                  }),
              );
          }
        return { row, state, keys };
      });
      await Promise.all(books.values());
      const waiting = [],
        changes = [];
      for (const { row, state, keys } of jobs) {
        stats.checked++;
        const at = now();
        let next = match(state, null, at);
        for (const key of keys) {
          const q = await books.get(key);
          if (!q || q.at < at - 12000 || q.at > at + 3000) {
            failed = true;
            continue;
          }
          next = match(next, q, at);
        }
        // Never overwrite a concurrent cancellation, expiry, account edit or foreground fill.
        const tail = [
          due(next, at + cadence),
          row.owner,
          row.revision,
          row.next_check,
        ];
        if (next === state) waiting.push(tail);
        else {
          stats.changed++;
          changes.push(
            db(
              "UPDATE practice_accounts SET state=?,revision=?,next_check=? WHERE owner=? AND revision=? AND next_check=?",
              JSON.stringify(next),
              crypto.randomUUID(),
              ...tail,
            ),
          );
        }
      }
      // Don't rewrite a portfolio or advance its revision when the check found
      // no changes. One conditional statement reschedules all idle rows on a page.
      if (waiting.length)
        changes.push(
          db(
            `WITH due(next,id,rev,prior) AS (VALUES ${waiting.map(() => "(?,?,?,?)").join(",")})
         UPDATE practice_accounts AS a SET next_check=due.next FROM due
         WHERE a.owner=due.id AND a.revision=due.rev AND a.next_check=due.prior`,
            ...waiting.flat(),
          ),
        );
      if (env.DB.batch && changes.length > 1) await env.DB.batch(changes);
      else for (const statement of changes) await statement.run();
      if (results.length < limit) break;
    }
    const lag = await queueDepth(env, now());
    stats.waiting = lag.waiting;
    stats.oldestMs = lag.oldestMs;
    failed ||= lag.oldestMs > 1800000;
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
  if (stats.checked || failed)
    console.info(
      "Order sweep",
      JSON.stringify({ ...stats, failed, elapsedMs: end - t }),
    );
  return stats;
}
async function queueDepth(env, time) {
  const { results } = await env.DB.prepare(
    "SELECT COUNT(*) AS waiting, MIN(next_check) AS oldest FROM practice_accounts WHERE next_check>0 AND next_check<=?",
  )
    .bind(time)
    .all();
  return {
    waiting: results[0]?.waiting || 0,
    oldestMs: results[0]?.oldest ? time - results[0].oldest : 0,
  };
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
    ...(await queueDepth(env, Date.now())),
    status: !w.beat
      ? "starting"
      : w.incident
        ? "degraded"
        : Date.now() - w.beat > 1800000
          ? "delayed"
          : "healthy",
  };
}
