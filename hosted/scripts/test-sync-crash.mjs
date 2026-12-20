import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const child = process.argv[2] === "worker";
if (!child) {
  fs.mkdirSync("work", { recursive: true });
  buildSync({
    stdin: {
      contents: 'export * from "./lib/bank-service";',
      resolveDir: process.cwd(),
    },
    platform: "node",
    bundle: true,
    outfile: "work/sync-crash.cjs",
  });
}
const { bankService } = createRequire(import.meta.url)(
  "../work/sync-crash.cjs",
);
const dir = child ? process.argv[3] : fs.mkdtempSync("work/drill-");
const file = dir + "/state.db",
  sql = new DatabaseSync(file);
if (!child)
  sql.exec(fs.readFileSync("drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
const db = {
  prepare: (s) => ({
    bind: (...v) => {
      const q = sql.prepare(s);
      return {
        first: async () => q.get(...v),
        run: async () => {
          const result = q.run(...v);
          if (child && s.includes("UPDATE records"))
            process.kill(process.pid, "SIGKILL");
          return { meta: { changes: result.changes } };
        },
      };
    },
  }),
};
const env = {
  DB: db,
  PLAID_ENV: "sandbox",
  PLAID_SECRET: "testing",
  PLAID_CLIENT_ID: "testing",
  BANK_DATA_KEY: Buffer.alloc(32, 8).toString("base64"),
};
const cursors = [];
globalThis.fetch = async (url, opts) => {
  const path = new URL(url).pathname;
  if (path === "/link/token/create")
    return Response.json({
      link_token: "link-test",
      hosted_link_url: "https://secure.plaid.com/hl/example",
    });
  if (path === "/link/token/get")
    return Response.json({
      link_sessions: [
        { results: { item_add_results: [{ public_token: "public-test" }] } },
      ],
    });
  if (path === "/item/public_token/exchange")
    return Response.json({ access_token: "sandbox-test" });
  const { cursor } = JSON.parse(opts.body);
  cursors.push(cursor);
  assert.equal(path, "/transactions/sync");
  const row = {
    transaction_id: "pending",
    amount: 13.45,
    iso_currency_code: "CAD",
    date: "2026-12-01",
    account_id: "Everyday",
    name: "Cafe",
    pending: true,
  };
  if (!cursor)
    return Response.json({
      added: [row],
      modified: [],
      removed: [],
      next_cursor: "next",
      has_more: true,
    });
  if (cursor === "next")
    return Response.json({
      added: [
        {
          ...row,
          transaction_id: "posted",
          pending_transaction_id: "pending",
          pending: false,
          amount: 16.78,
        },
      ],
      removed: [{ transaction_id: "pending" }],
      modified: [],
      next_cursor: "done",
      has_more: false,
    });
  return Response.json({
    added: [],
    modified: [],
    removed: [],
    next_cursor: "done",
    has_more: false,
  });
};
async function call(op, version, status = 200) {
  const res = await bankService(
    new Request("https://app.example/api/bank", {
      method: op ? "POST" : "GET",
      body: op ? JSON.stringify({ op, version }) : undefined,
      headers: {
        origin: "https://app.example",
        "content-type": "application/json",
      },
    }),
    env,
    "owner",
  );
  assert.equal(res.status, status);
  return res.json();
}
if (child) {
  await call("sync", 2);
  process.exit(3);
}
try {
  await call("start", 0);
  await call("finish", 1);
  const worker = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), "worker", dir],
    { timeout: 10000 },
  );
  assert.equal(worker.signal, "SIGKILL");
  const staged = await call();
  assert.deepEqual(
    [staged.book.rows.length, staged.pages, staged.version],
    [0, 1, 3],
  );
  await call("sync", 2, 409);
  const full = await call("sync", 3);
  assert.deepEqual(cursors, ["next"]);
  assert.deepEqual(
    [
      full.pages,
      full.book.rows.length,
      full.book.rows[0].amount,
      full.book.rows[0].pending,
    ],
    [0, 1, "-16.78", false],
  );
  const retry = await call("sync", 4);
  assert.deepEqual(retry.book, full.book);
  assert.deepEqual(cursors, ["next", "done"]);
  console.log(
    "Bank worker terminated after page 1. Hidden stage, stale rejection, resume, cross-page settlement and no-op retry passed.",
  );
} finally {
  sql.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
