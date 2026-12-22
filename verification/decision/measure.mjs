// Disposable migrated database only. Compare fixed CAD debit totals, not HTTP latency.
import pg from "pg";
import { performance } from "node:perf_hooks";
const connectionString = process.env.TEST_DATABASE_URL;
if (
  !connectionString ||
  !new URL(connectionString).pathname.endsWith("_test") ||
  process.env.MF_DECISION !== "disposable"
)
  throw Error("Use an isolated test database");
const db = new pg.Pool({ connectionString, max: 16 });
const sql = (s, p) => db.query(s, p).then((r) => r.rows);
const aggregate = `SELECT $3::bigint+coalesce(sum((after_fact->>'cents')::bigint * -1),0) AS cents
FROM replay_events WHERE user_id=$1 AND revision>$2 AND revision<=2`;
try {
  for (const n of [10000, 100000]) {
    const [{ id }] = await sql(
      "INSERT INTO users(email,password_hash) VALUES(gen_random_uuid()::text||'@example.invalid','test') RETURNING id",
    );
    try {
      await sql(
        "INSERT INTO accounts(id,user_id,name,type,currency) VALUES($1,$1,'fixture','checking','CAD')",
        [id],
      );
      const insert = `INSERT INTO transactions(user_id,account_id,source,description,date,currency,amount)
 SELECT $1,$1,'manual','fixture','2026-11-01','CAD',-1 FROM generate_series(1,$2)`;
      // A transaction-local rollback restores the trigger even if interrupted.
      const c = await db.connect();
      let off;
      try {
        await c.query("BEGIN");
        await c.query("ALTER TABLE transactions DISABLE TRIGGER replay_trace");
        let t = performance.now();
        await c.query(insert, [id, n]);
        off = performance.now() - t;
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
      let t = performance.now();
      await sql(insert, [id, n]);
      let on = performance.now() - t;
      t = performance.now();
      const [{ spent }] = await sql(
        "SELECT sum(-100*amount)::bigint spent FROM transactions WHERE user_id=$1",
        [id],
      );
      const checkpoint = performance.now() - t;
      await sql(insert, [id, 100]);
      const [{ bytes }] = await sql(
        "SELECT sum(pg_column_size(e)) bytes FROM replay_events e WHERE user_id=$1",
        [id],
      );
      console.log(JSON.stringify({ n, off, on, checkpoint, bytes }));
      for (const readers of [1, 4, 16]) {
        for (let k = -1; k < 5; k++) {
          for (const suffix of k % 2 ? [true, false] : [false, true]) {
            const ms = await Promise.all(
              Array.from({ length: readers }, async () => {
                const t = performance.now();
                const [{ cents }] = await sql(aggregate, [
                  id,
                  suffix ? 1 : 0,
                  suffix ? spent : 0,
                ]);
                if (+cents !== (n + 100) * 100) throw Error("amount mismatch");
                return +(performance.now() - t).toFixed(3);
              }),
            );
            if (k >= 0)
              console.log(JSON.stringify({ n, readers, k, suffix, ms }));
          }
        }
      }
    } finally {
      await sql("DELETE FROM ledger_changes WHERE user_id=$1", [id]);
      await sql("DELETE FROM users WHERE id=$1", [id]);
    }
  }
} finally {
  await db.end();
}
