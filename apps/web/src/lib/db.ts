import pg, { type PoolClient } from "pg";
const globalDb = globalThis as unknown as { myfinancePool?: pg.Pool };
export function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  if (globalDb.myfinancePool) return globalDb.myfinancePool;
  const url = new URL(process.env.DATABASE_URL);
  const mode =
    process.env.DATABASE_SSL ??
    url.searchParams.get("sslmode") ??
    process.env.PGSSLMODE;
  if (
    mode &&
    ![
      "false",
      "disable",
      "true",
      "require",
      "verify-ca",
      "verify-full",
    ].includes(mode)
  )
    throw Error(
      "Use a verified PostgreSQL TLS mode or explicitly disable local TLS",
    );
  if (mode) {
    url.searchParams.delete("ssl");
    url.searchParams.delete("sslmode");
    url.searchParams.delete("uselibpqcompat");
  }
  const pool = new pg.Pool({
    connectionString: url.toString(),
    ...(mode
      ? {
          ssl: ["disable", "false"].includes(mode)
            ? false
            : { rejectUnauthorized: true },
        }
      : {}),
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  });
  pool.on("error", () => console.error("Idle database connection lost"));
  globalDb.myfinancePool = pool;
  return pool;
}
export async function transaction<T>(
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  const c = await db().connect();
  let discard = false;
  try {
    await c.query("BEGIN");
    const value = await fn(c);
    await c.query("COMMIT");
    return value;
  } catch (e) {
    try {
      await c.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw e;
  } finally {
    c.release(discard);
  }
}
