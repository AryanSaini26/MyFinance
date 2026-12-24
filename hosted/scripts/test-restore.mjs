import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import fs from "node:fs";
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
fs.mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/revisions";export * from "./lib/backend";export * from "./lib/statement";export * from "./lib/sources";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  outfile: "work/restore.cjs",
});
const { route } = createRequire(import.meta.url)("../work/restore.cjs");
// Two connections model devices reading the same parent. Use the production route and schema.
import { backup } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "plans-"));
const source = join(dir, "current.db"),
  copy = join(dir, "backup.db");
const open = (path) => new DatabaseSync(path);
let writer = open(source);
writer.exec(fs.readFileSync("drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
let second = open(source);
async function send(conn, owner, method = "GET", body, code = 200) {
  const db = {
    prepare: (s) => ({
      bind: (...args) => {
        const st = conn.prepare(s);
        return {
          first: () => st.get(...args),
          run: () => ({ meta: st.run(...args) }),
          all: () => ({ results: st.all(...args) }),
        };
      },
    }),
  };
  const root = "https://example.test";
  const result = await route(
    new Request(root + "/api/goals/versions", {
      method,
      headers: { origin: root, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    db,
    owner,
  );
  assert.equal(result.status, code);
  return result.json();
}
try {
  const owner = "one",
    other = "two";
  const draft = {
    schema: 1,
    name: "Trial",
    observations: [
      { month: "2026-12", income: "6000.00", expenses: "3500.00", count: 2 },
    ],
    parent: 0,
    request: crypto.randomUUID(),
    plan: {
      currency: "CAD",
      start: "2027-01",
      years: 18,
      returnBps: 500,
      inflationBps: 0,
      invested: "25000",
      target: "1000000",
      cost: "0",
      costMonth: 12,
      takeHome: "6000",
      expenses: "3500",
      includeGoals: true,
    },
    goals: [],
  };

  await send(writer, owner, "POST", draft);
  await send(second, owner, "POST", draft); // lost reply
  await send(second, other, "POST", { ...draft, name: "Different owner" });
  assert.equal((await send(second, owner)).length, 1);
  for (let parent = 1; parent <= 24; parent++) {
    const a = {
      ...draft,
      parent,
      name: "Revision " + (parent + 1),
      request: crypto.randomUUID(),
    };
    const b = { ...a, name: "Stale draft", request: crypto.randomUUID() };
    const first = parent % 2 ? writer : second;
    const last = parent % 2 ? second : writer;
    await send(first, owner, "POST", a);
    await send(last, owner, "POST", b, 409);
    await send(last, owner, "POST", a);
    await send(first, owner, "POST", { ...a, name: "Reused request" }, 409);
  }
  await send(second, owner, "PATCH", { revision: 24, archived: true });
  const snapshot = (conn) =>
    conn.prepare("SELECT * FROM versions ORDER BY owner,revision").all();
  const expected = snapshot(writer);
  assert.equal(expected.length, 26);
  await backup(writer, copy);
  second.close();
  writer.close();
  writer = open(copy);
  second = open(copy);
  assert.equal(
    writer.prepare("PRAGMA integrity_check").get().integrity_check,
    "ok",
  );
  assert.deepEqual(snapshot(writer), expected);
  const recent = await send(writer, owner);
  assert.equal(recent.length, 20);
  assert.equal(recent[1].archived, true);
  assert.equal(recent[0].revision, 25);
  assert.equal((await send(second, other))[0].payload.name, "Different owner");
  await send(second, owner, "POST", draft);
  assert.deepEqual(snapshot(writer), expected);
  await send(second, owner, "POST", {
    ...draft,
    request: crypto.randomUUID(),
    parent: 25,
  });
  assert.equal((await send(writer, owner))[0].revision, 26);
  console.log(
    "Restore: 2 owners, 24 stale drafts and 24 changed retries rejected, 26 rows restored exactly, replay unchanged, next revision committed.",
  );
} finally {
  if (second.isOpen) second.close();
  if (writer.isOpen) writer.close();
  rmSync(dir, { recursive: true, force: true });
}
