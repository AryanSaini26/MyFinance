import { Database } from "bun:sqlite";
import { test, expect } from "bun:test";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "galene-interop-"));
process.env.GALENE_DATA_DIR = dir;
process.env.GALENE_DB_PATH = join(dir, "test.db");
process.env.GALENE_ALLOW_EPHEMERAL_DATA = "1";
const { migrate } = await import("./src/lib/server/db");
const { buildFileImportPreview, commitImportPreview } = await import(
  "./src/lib/server/csvImport"
);
const { parseOfx } = await import("./src/lib/server/ofxImport");
const { parseStatement } = await import(
  "../myfinance/verification/practice/public/myfinance/ofx.mjs"
);
const { accountScope } = await import(
  "../myfinance/verification/practice/public/myfinance/bank-file.mjs"
);
const db = new Database(process.env.GALENE_DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
migrate(db);
db.query(
  "INSERT INTO users (name,email,password_hash,is_admin) VALUES ('Example','example@example.test','x',1)",
).run();
const userId = Number(
  (db.query("SELECT id FROM users").get() as { id: number }).id,
);
const bank = readFileSync("src/lib/server/fixtures/sample-bank.ofx", "utf8");
const card = readFileSync("src/lib/server/fixtures/sample-card.qfx", "utf8");
const fixed = bank.replace("not-a-date", "20260317");
const other = fixed.replace("123456789", "987654321");
test("bad date policies, valid posted cents and account scope", () => {
  expect(() => parseStatement(bank)).toThrow();
  expect(parseOfx(bank).transactions.filter((t) => !t.date).length).toBe(1);
  for (const data of [fixed, card]) {
    expect(
      parseOfx(data).transactions.map((t) => [t.date, t.amountCents]),
    ).toEqual(parseStatement(data).entries.map((t) => [t.day, t.amount]));
  }
  expect(
    accountScope(parseStatement(fixed).entries, parseStatement(other).entries),
  ).toBe("different");
});
test("FITID replays are scoped to account", () => {
  for (const [text, created, skipped] of [
    [fixed, 3, 0],
    [fixed, 0, 3],
    [other, 3, 0],
    [other, 0, 3],
  ] as const) {
    const result = buildFileImportPreview(userId, text, "example.ofx", {
      createAccounts: true,
      createCategories: false,
      createTags: false,
    });
    if ("error" in result) throw new Error(result.error);
    expect(result.okCount).toBe(created);
    expect(result.skippedCount).toBe(skipped);
    expect(commitImportPreview(userId, result.id)).toEqual({
      created,
      skipped,
      failed: 0,
    });
  }
});
