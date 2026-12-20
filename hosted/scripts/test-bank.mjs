import "./test-household.mjs";
import { DatabaseSync } from "node:sqlite";
import { buildSync } from "esbuild";
import fs from "node:fs";
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
fs.mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/bank-service";export * from "./lib/ledger-plan";export * from "./lib/live-budget";export * from "./lib/bank";export * from "./lib/paper-session";export * from "./lib/backend";export * from "./lib/statement";export * from "./lib/sources";',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  outfile: "work/bank.cjs",
});
const {
  rolling,
  todayCanada,
  deriveBudget,
  route,
  bankService,
  parseBankFile,
  statementFields,
  reconcile,
  adjust,
  blank,
  checkPeriod,
  asSheet,
  balance,
  suggestions,
  statement,
  remember,
  recall,
  forget,
} = createRequire(import.meta.url)("../work/bank.cjs");
const sql = new DatabaseSync(":memory:");
sql.exec(fs.readFileSync("drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
const db = {
  prepare: (s) => ({
    bind: (...xs) => {
      const q = sql.prepare(s);
      return {
        first: () => q.get(...xs),
        all: () => ({ results: q.all(...xs) }),
        run: () => ({ meta: q.run(...xs) }),
      };
    },
  }),
  batch: (a) => a.map((q) => q.run()),
};
const root = "https://myfinance.test";
let count = 0;
async function call(
  path,
  method = "GET",
  body,
  code = 200,
  user = "owner",
  origin = root,
) {
  const req = new Request(root + "/api/" + path, {
    method,
    body: JSON.stringify(body),
    headers: { origin, "Content-Type": "application/json" },
  });
  const response = await route(req, db, user);
  const result = await response.json();
  assert.equal(
    response.status,
    code,
    path + " unexpected response " + JSON.stringify(result).slice(0, 130),
  );
  count++;
  return result;
}
const scope = (await call("session")).scope;
assert.match(scope, /^[a-f0-9]{64}$/);
assert.equal((await call("session")).scope, scope);
assert.notEqual(
  (await call("session", "GET", undefined, 200, "different")).scope,
  scope,
);
await call("session", "GET", undefined, 401, null);
const items = parseBankFile(
  "id,date,account,description,amount,category,status\na,2026-12-01,Main,Pay,3800,Income,posted\nb,2026-12-02,Main,Rent,-1250,Housing,posted\nc,2026-12-03,Main,Move,-300,Transfer,posted\nc,2026-12-04,Save,From chequing,300,Transfer,posted\ne,2026-12-05,Main,Café,-55,Dining,pending",
  "",
);
const [a, b, c, d, e] = items;
const g = { ...e, id: "g", amount: "-60", prior: "e", pending: false };
const split = parseBankFile(
  'Transaction ID,Transaction Date,Description,Debit,Credit\nx,2026/12/05,"Café, bar",50.99,',
  "Visa",
);
assert.equal(split[0].amount, "-50.99");
assert.equal(split[0].memo, "Café, bar");
const ofx =
  "<OFX><CURDEF>CAD<BANKTRANLIST><STMTTRN><TRNAMT>-1.10<DTPOSTED>20261206000000<FITID>bank-id<NAME>Pay &amp; Go</STMTTRN></BANKTRANLIST>";
assert.equal(parseBankFile(ofx, "Visa")[0].memo, "Pay & Go");
assert.throws(() => parseBankFile(ofx, ""));
assert.throws(() => parseBankFile(ofx.replace("CAD", "USD"), "Visa"));
assert.throws(() => parseBankFile("date,amount\n2026-12-08,-10", "Visa"));
assert.throws(() =>
  reconcile(blank(), { items: [a, { ...a, amount: "10" }], removed: [] }),
);
for (const entries of [
  [g, e],
  [e, g],
]) {
  const result = reconcile(blank(), { items: entries, removed: [] });
  assert.equal(result.book.rows.length, 1);
  assert.equal(result.book.rows[0].id, "g");
  assert.equal(
    reconcile(result.book, { items: [e], removed: [] }).changed,
    false,
  );
  assert.throws(() =>
    reconcile(result.book, { items: [{ ...g, id: "other" }], removed: [] }),
  );
}
const env = { DB: db };
async function endpoint(body, code = 200, user = "one", origin = root) {
  const res = await bankService(
    new Request(root + "/api/bank", {
      method: body ? "POST" : "GET",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
    user,
  );
  const result = await res.json();
  assert.equal(res.status, code, JSON.stringify(result).slice(0, 180));
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  count++;
  return result;
}
await endpoint(undefined, 401, null);
await endpoint({ op: "clear", version: 0 }, 403, "one", "https://wrong.test");
await endpoint({ op: "start", version: 0 }, 503);
await endpoint(
  { op: "import", version: 0, items: [{ ...a, amount: "-0" }] },
  400,
);
let v = await endpoint({ op: "import", version: 0, items });
assert.equal(v.version, 1);
assert.equal(v.book.rows.length, 5);
assert.equal((await endpoint(undefined, 200, "other")).book.rows.length, 0);
await endpoint({ op: "clear", version: 0 }, 409);
const action = async (op, extra = {}) =>
  (v = await endpoint({ op, version: v.version, ...extra }));
await action("import", { items });
assert.equal(v.version, 1);
const prior = v.book.rows.find((x) => x.id === "e").uid;
await action("category", { id: prior, value: "Lunch" });
const p = {
  account: "Main",
  from: "2026-12-01",
  to: "2026-12-31",
  opening: "1000",
  closing: "3190",
};
const calc = () =>
  balance(v.book.rows, p.account, p.opening, p.closing, p.from, p.to);
assert.equal(calc().difference, "-60.00");
await endpoint({ op: "check", version: v.version, check: p }, 400);
await action("import", { items: [g] });
assert.equal(v.book.rows.find((x) => x.uid === prior).custom, "Lunch");
assert.equal(calc().difference, "0.00");
await action("check", { check: p });
assert.equal(v.book.checks.length, 1);
const policy = { months: 3, partial: false };
const asOf = "2027-01-08";
assert.match(deriveBudget(v.book, policy, asOf).error, /transfers/);
assert.equal(todayCanada(new Date("2027-01-01T03:10:00Z")), "2026-12-31");
const [[x, y]] = suggestions(v.book);
assert.equal(suggestions(adjust(v.book, x.uid, "category", "Rent")).length, 0);
await action("pair", { id: x.uid, value: y.uid });
assert.equal(suggestions(v.book).length, 0);
assert.equal(calc().expected, "3190.00");
const base = {
  name: "My scenario",
  plan: {
    currency: "CAD",
    start: "2026-12",
    target: "1000000",
    invested: "25000",
    takeHome: "6000",
    expenses: "3500",
    years: 18,
    returnBps: 500,
    inflationBps: 0,
    cost: "0",
    costMonth: 12,
    includeGoals: true,
  },
  goals: [],
};
const follow = { base, ...policy };
await endpoint(
  { op: "follow", version: v.version, follow, scope: "a".repeat(64) },
  409,
);
await endpoint(
  { op: "follow", version: v.version, follow: { ...follow, months: 7 } },
  400,
);
await action("follow", { follow });
assert.deepEqual((await endpoint()).follow, follow);
assert.equal((await endpoint(undefined, 200, "two")).follow, undefined);
const current = deriveBudget(v.book, policy, asOf).budget;
assert.equal(current.takeHome, "3800.00");
assert.equal(current.net, "2490.00");
assert.equal(current.observations[0].count, 3);
assert.equal(deriveBudget(v.book, policy, "2026-12-25").budget, null);
const preSettlement = reconcile(blank(), {
  items: [a, b, e],
  removed: [],
}).book;
assert.equal(
  deriveBudget(preSettlement, { months: 1, partial: true }, "2026-12-01").budget
    .net,
  "3800.00",
);
assert.equal(deriveBudget(preSettlement, policy, asOf).budget.net, "2550.00");
const after = reconcile(preSettlement, {
  items: [g, { ...b, amount: "-1300" }],
  removed: [],
}).book;
assert.equal(deriveBudget(after, policy, asOf).budget.net, "2440.00");
const extra = { month: "2026-10", count: 1, expenses: "10.01", income: "1" };
const mean = rolling(
  [
    extra,
    { ...extra, month: "2026-09" },
    { ...extra, month: "2026-11", count: 0 },
    ...current.observations,
  ],
  policy,
  asOf,
);
assert.equal(mean.expenses, "660.01");
assert.equal(mean.observations.length, 2);
assert.equal(
  rolling([{ ...extra, income: "9999999999999" }], policy, asOf),
  null,
);
await action("pause");
assert.equal((await endpoint()).follow, undefined);
await action("exclude", { id: prior });
assert.equal(calc().difference, "0.00");
assert.equal(deriveBudget(v.book, policy, asOf).budget.expenses, "1250.00");
const replay = reconcile(v.book, {
  items: [{ ...g, amount: "-59.99" }],
  removed: [],
});
assert.equal(replay.book.rows.find((r) => r.uid === prior).excluded, true);
await action("include", { id: prior });
assert.equal(deriveBudget(v.book, policy, asOf).budget.net, "2490.00");
const report = statement(asSheet(v.book), "", "");
assert.equal(Number(report.observations[0].expenses), 1310);
assert.equal(Number(report.observations[0].income), 3800);
await action("unpair", { id: y.uid });
assert.equal(suggestions(v.book).length, 1);
await action("pair", { id: x.uid, value: y.uid });
await action("import", { items: [{ ...c, amount: "-299.99" }] });
assert.equal(
  v.book.rows.some((r) => r.paired),
  false,
);
assert.equal(calc().difference, "-0.01");
assert.match(deriveBudget(v.book, policy, asOf).error, /balances/);
assert.throws(() => checkPeriod(v.book, p));
await action("clear");
assert.equal(v.book.rows.length, 0);
Object.assign(env, {
  PLAID_ENV: "sandbox",
  PLAID_SECRET: "fixture",
  PLAID_CLIENT_ID: "fixture",
  BANK_DATA_KEY: Buffer.alloc(32, 7).toString("base64"),
});
const tx = {
  transaction_id: "A",
  account_id: "Main",
  iso_currency_code: "CAD",
  amount: 22.01,
  date: "2026-12-03",
  name: "Shop",
  pending: true,
};
const page = (next_cursor, added = [], has_more = false) => ({
  added,
  next_cursor,
  has_more,
  modified: [],
  removed: [],
});
const queue = [
  page("first", [tx], true),
  null,
  { error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" },
  page("restart", [tx], true),
  page("commit"),
  {
    ...page("second", [
      {
        ...tx,
        transaction_id: "B",
        pending_transaction_id: "A",
        pending: false,
        amount: 23,
      },
    ]),
    removed: [{ transaction_id: "A" }],
  },
  {
    ...page("correction"),
    modified: [{ ...tx, transaction_id: "B", pending: false, amount: 23.78 }],
  },
  page("bad", [{ ...tx, iso_currency_code: "USD" }]),
  { ...page("final"), removed: [{ transaction_id: "B" }] },
];
const cursors = [];
globalThis.fetch = async (url, opt) => {
  assert.equal(new URL(url).origin, "https://sandbox.plaid.com");
  const data = JSON.parse(opt.body);
  if (url.endsWith("/link/token/create"))
    return Response.json({
      link_token: "link-fixture",
      hosted_link_url: "https://secure.plaid.com/hl/test",
    });
  if (url.endsWith("/link/token/get")) {
    assert.equal(data.link_token, "link-fixture");
    return Response.json({
      link_sessions: [
        { results: { item_add_results: [{ public_token: "public-fixture" }] } },
      ],
    });
  }
  if (url.endsWith("/item/public_token/exchange")) {
    assert.equal(data.public_token, "public-fixture");
    return Response.json({ access_token: "access-fixture" });
  }
  assert.equal(data.access_token, "access-fixture");
  if (url.endsWith("/item/remove")) return Response.json({});
  assert.ok(url.endsWith("/transactions/sync"));
  cursors.push(data.cursor);
  const r = queue.shift();
  if (!r) throw Error("failed request");
  return Response.json(r);
};
const stored = () =>
  sql.prepare("select data from records where owner='one'").get().data;
await action("start");
assert.equal(v.linking, true);
assert.ok(!stored().includes("link-fixture"));
await action("finish");
assert.equal(v.connected, true);
assert.ok(
  !stored().includes("access-fixture") &&
    !JSON.stringify(v).includes("access-fixture"),
);
await call("storage", "DELETE", undefined, 409, "one");
await endpoint({ op: "sync", version: v.version }, 503);
v = await endpoint();
assert.equal(v.pages, 1);
assert.equal(v.book.rows.length, 0);
await endpoint({ op: "sync", auto: true, version: v.version }, 409);
await action("auto", { auto: true });
assert.equal((await endpoint()).auto, true);
await action("sync", { auto: true });
const committed = v.version;
await action("sync", { auto: true });
assert.equal(v.version, committed);
await action("auto", { auto: false });
assert.equal((await endpoint()).auto, false);
assert.equal(v.pages, 0);
assert.deepEqual(cursors, [undefined, "first", "first", undefined, "restart"]);
assert.equal(v.book.rows[0].amount, "-22.01");
const uid = v.book.rows[0].uid;
await action("sync");
assert.equal(v.book.rows.length, 1);
assert.equal(v.book.rows[0].uid, uid);
await action("sync");
assert.equal(v.book.rows[0].amount, "-23.78");
await endpoint({ op: "sync", version: v.version }, 502);
await action("sync");
assert.equal(v.book.rows.length, 0);
assert.equal(cursors.at(-1), "correction");
await action("unlink");
assert.equal(v.connected, false);
assert.equal(JSON.parse(stored()).access, undefined);
console.log(
  count,
  "bank/session HTTP checks passed, plus transaction lifecycle, transfer reversal, variance, cursor recovery and token isolation",
);
// Structured cloning simulates the IndexedDB key boundary. Web Crypto is native.
const memory = new Map(),
  keys = new Map();
globalThis.sessionStorage = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => memory.set(k, v),
  removeItem: (k) => memory.delete(k),
};
globalThis.indexedDB = {
  open() {
    const req = {
      result: {
        close() {},
        transaction() {
          const tx = {
            objectStore() {
              return {
                openCursor: () => ({}),
                get(id) {
                  const q = { result: structuredClone(keys.get(id)) };
                  queueMicrotask(() => q.onsuccess());
                  return q;
                },
                delete: (id) => keys.delete(id),
                put: (v, id) => keys.set(id, structuredClone(v)),
              };
            },
          };
          setImmediate(() => tx.oncomplete());
          return tx;
        },
      },
    };
    queueMicrotask(() => req.onsuccess());
    return req;
  },
};
let principal = scope;
globalThis.fetch = async (url, init) => {
  assert.equal(url, "/api/session");
  assert.equal(init.method, "GET");
  assert.equal(init.body, undefined);
  return Response.json({ scope: principal });
};
const paper = { id: "PK" + "X".repeat(18), secret: "Z".repeat(40) };
await assert.rejects(remember({ ...paper, id: "invalid" }));
const end = await remember(paper);
assert.equal(keys.size, 1);
assert.equal([...keys.values()][0].key.extractable, false);
assert.ok(
  ![...memory.values()].some(
    (m) => m.includes(paper.id) || m.includes(paper.secret),
  ),
);
assert.deepEqual(await recall(), { pair: paper, until: end });
principal = "other";
await assert.rejects(recall());
principal = scope;
const [slot, raw] = [...memory.entries()][0];
const tampered = JSON.parse(raw);
tampered.sealed[0] ^= 1;
memory.set(slot, JSON.stringify(tampered));
await assert.rejects(recall());
memory.set(slot, raw);
await forget();
assert.equal(await recall(), null);
assert.equal(keys.size, 0);
await remember(paper);
const original = Date.now;
Date.now = () => original() + 13 * 3600000;
assert.equal(await recall(), null);
assert.equal(keys.size, 0);
Date.now = original;
console.log(
  "Refresh vault passed round-trip, invalid key, isolation, ciphertext integrity, expiry and disconnect",
);

const source =
  ofx.replace(
    "<BANKTRANLIST>",
    "<BANKTRANLIST><DTSTART>20261201<DTEND>20261231",
  ) + "<LEDGERBAL><BALAMT>999.12<DTASOF>20261231";
const review = statementFields(source, parseBankFile(source, "Visa"));
assert.deepEqual(review, {
  from: "2026-12-01",
  to: "2026-12-31",
  account: "Visa",
  opening: "",
  closing: "999.12",
});
assert.equal(
  statementFields(
    source.replace("DTASOF>20261231", "DTASOF>20261230"),
    parseBankFile(source, "Visa"),
  ).closing,
  "",
);
assert.equal(statementFields("", items), null);
const totals = balance(
  reconcile(blank(), { items, removed: [] }).book.rows,
  "Main",
  "1000",
  "3190",
  "2026-12-01",
  "2026-12-31",
);
assert.deepEqual(
  [totals.credits, totals.debits, totals.pendingTotal],
  ["3800.00", "1550.00", "-55.00"],
);
console.log(
  "Multi-account handling, statement prefill and posted-vs-pending breakdown passed",
);
