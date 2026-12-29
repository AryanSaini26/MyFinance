import "./test-close.mjs";
import "./test-review-room.mjs";
import "./test-paydays.mjs";
import "./test-inspector.mjs";
import "./test-fill-study.mjs";
import "./test-settlement.mjs";
import "./test-watch-rules.mjs";
import "./test-variance.mjs";
import "./test-usability.mjs";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { replay, tape } from "../public/myfinance/replay.mjs";
import { practice } from "../worker/practice.js";
const db = new DatabaseSync(":memory:");
for (const file of readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("drizzle/" + file, "utf8"));
const env = {
  DB: {
    prepare: (s) => ({
      bind: (...p) => ({
        first: () => db.prepare(s).get(...p),
        run: () => db.prepare(s).run(...p),
      }),
    }),
  },
};
const { publicKey, privateKey } = await generateKeyPair("RS256");
const origin = "https://aryansaini.dev";
const req = async (
  path,
  status,
  cookie = "",
  data = undefined,
  rev = "new",
  method = data ? "POST" : "GET",
  site = origin,
) => {
  const r = await practice(
    new Request(origin + "/api/practice/" + path, {
      method,
      headers: {
        origin: site,
        "X-Practice": "1",
        cookie,
        "If-Match": '"' + rev + '"',
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    }),
    env,
    path,
    publicKey,
  );
  assert.equal(r.status, status, path);
  assert.match(r.headers.get("cache-control"), /no-store/);
  const cookies = r.headers.getSetCookie();
  for (const c of cookies) assert.match(c, /Secure; HttpOnly; SameSite=Lax/);
  return { ...(await r.json()), cookie: cookies.at(-1)?.split(";")[0] };
};
const login = async (sub) => {
  const c = await req("challenge", 200, "", {});
  const issue = (
    nonce = c.nonce,
    aud = c.client,
    iss = "https://accounts.google.com",
    exp = "5m",
  ) =>
    new SignJWT({ nonce })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(sub)
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  for (const args of [
    ["wrong"],
    [undefined, "another-client"],
    [undefined, undefined, "wrong"],
    [undefined, undefined, undefined, 1],
  ])
    await req("google", 401, c.cookie, { credential: await issue(...args) });
  const data = { credential: await issue() };
  const res = await req("google", 200, c.cookie, data);
  await req("google", 409, c.cookie, data);
  return res.cookie;
};
assert.equal((await req("session", 200)).signedIn, false);
await req("classic0", 401);
await req("replay", 401);
await req("challenge", 403, "", {}, "new", "POST", "https://example.org");
const a = await login("guest-a"),
  b = await login("guest-b"),
  a2 = await login("guest-a");
assert.equal((await req("session", 200, a)).signedIn, true);
const prefKey = async cookie => (await req("account", 200, cookie)).watchScope;
assert.match(await prefKey(a), /^[a-f0-9]{64}$/);
assert.equal(await prefKey(a), await prefKey(a2));
assert.notEqual(await prefKey(a), await prefKey(b));
const put = (c, s, n, t = "new") => req("replay", n, c, s, t, "PUT");
for (const state of [
  [7, 1, 5],
  [1, 2, 5],
  [2, 1, -1],
  [1, 0, 101],
  [0.2, 0, 0],
  {},
  [],
])
  await put(a, state, 422);
const one = await put(a, [1, 1, 5], 200);
assert.deepEqual((await req("replay", 200, a2)).state, [1, 1, 5]);
assert.equal((await req("replay", 200, b)).state, null);
await put(b, [1, 1, 5], 412, one.revision);
const two = await put(a2, [2, 3, 0], 200, one.revision);
await put(a, [2, 0, 0], 412, one.revision);
await req("replay", 412, b, undefined, two.revision, "DELETE");
await req("replay", 200, a, undefined, two.revision, "DELETE");
import "./test-statement.mjs";
import { checkMonthAPI } from "./test-month-review.mjs";
await checkMonthAPI(req, await login("month-review"));
// Two independent devices for the same synthetic owner, using real account actions.
const planner = await login("cash-flow"),
  phone = await login("cash-flow");
const makePlan = {
  type: "plan",
  month: "2027-05",
  income: 350000,
  goal: 60000,
  limits: [120000, 50000, 0, 0, 0, 0],
};
const started = await req("account", 200, planner, makePlan);
const { example } = await import("../public/myfinance/cashflow.mjs");
const action = { type: "schedule", month: makePlan.month, flow: example };
const calendar = await req("account", 200, phone, action, started.revision);
await req("account", 412, planner, { ...action, flow: null }, started.revision);
assert.deepEqual(
  (await req("account", 200, planner)).state.months[makePlan.month].flow,
  example,
);
assert.equal(
  (await req("account", 200, b)).state.months[makePlan.month],
  undefined,
);
await req(
  "account",
  422,
  phone,
  { ...action, flow: { ...example, weekly: -1 } },
  calendar.revision,
);
// The phone sees the same pre-payment snapshot after the laptop corrects
// both the charge and the calendar. Never accept a caller's own receipt.
const billId = crypto.randomUUID();
const reserve = await req("account", 200, planner, {
  type: "bill", id: billId, month: makePlan.month, day: "2027-05-02", amount: 16000, kind: 4,
}, calendar.revision);
const settle = await req("account", 200, phone, {
  type: "pay", id: billId, month: makePlan.month, paidOn: "2027-05-16",
  reservation: { amount: 1 },
}, reserve.revision);
const correction = {
  type: "amend", target: "expense", month: makePlan.month, id: billId, kind: 4,
  day: "2027-05-16", amount: 16800, reservation: { amount: 1 },
};
await req("account", 412, planner, correction, reserve.revision);
const amendedBill = await req("account", 200, planner, correction, settle.revision);
const clean = await req(
  "account",
  200,
  phone,
  { ...action, flow: null },
  amendedBill.revision,
);
assert.equal(clean.state.months[makePlan.month].flow, undefined);
const recovered = (await req("account", 200, planner)).state.months[makePlan.month].expenses[0];
assert.equal(recovered.amount, 16800);
assert.deepEqual(recovered.reservation, {
  day: "2027-05-02", amount: 16000, kind: 4,
  low: { date: "2027-05-08", balance: -3000 }, firstGap: "2027-05-08",
});
await req(
  "account",
  200,
  planner,
  { type: "clear", month: makePlan.month },
  clean.revision,
);
console.log(
  "Cash calendar round trip, stale writes, invalid schedule and owner isolation passed.",
);
import { testAccount } from "./test-account.mjs";
await testAccount(req, a, a2, b);
import { orderTests } from "./test-orders.mjs";
await orderTests(req, a, a2, b, db);
await req("logout", 200, a, {});
await req("replay", 401, a);
db.exec("UPDATE practice_sessions SET expires=0");
await req("replay", 401, a2);
let count = 0;
for (let i = 0; i <= 6; i++)
  for (let m = 0; m < 2 ** i; m++)
    for (let fee = 0; fee <= 100; fee += 5) {
      const x = replay([i, m, fee]);
      assert.deepEqual(x, replay([i, m, fee], tape.slice(0, 84 + i * 20)));
      assert.equal(x.history.length, i);
      assert.equal(x.values.length, 1 + i * 20);
      assert.equal(
        x.history.reduce((a, t) => a + t.change, 1e6),
        x.account,
      );
      assert.ok(x.dip <= 0 && x.dip >= -1);
      if (!m) assert.equal(x.account, 1e6);
      if (m === 2 ** i - 1) assert.equal(x.account, x.hold);
      count++;
    }
console.log(
  "Passed " +
    count +
    " replay states, verified ID claims, one-use login, account boundaries, conflict handling, expiry, logout and deletion",
);
import { closingPrices, trendChoices } from "../public/myfinance/closes.mjs";
import { dailyCloses } from "../worker/closing.js";
const today = Math.floor(Date.now() / 86400000) * 86400;
const bars = Array.from({ length: 205 }, (_, i) => [
  today - (204 - i) * 86400,
  "200",
  "400",
  "90",
  String(100 + i),
]);
for (const [symbol, key] of [
  ["BTC", "XXBTZUSD"],
  ["ETH", "XETHZUSD"],
]) {
  const data = { result: { [key]: bars }, error: [] };
  const closed = closingPrices(data, symbol);
  assert.equal(closed.length, 204);
  assert.equal(closed.at(-1).p, 303);
  assert.equal(trendChoices(closed, 6), 63);
  for (let i = 0; i <= 6; i++) {
    const mask = trendChoices(closed, i);
    const trial = replay([i, mask, 5], closed);
    assert.equal(trial.hold, trial.account);
    assert.equal(mask, trendChoices(closed.slice(0, 84 + 20 * i), i));
  }
  for (const bad of [
    bars.slice(0, -1),
    bars.slice(2),
    bars.toSpliced(44, 1, bars[0]),
    bars.toSpliced(44, 1, [bars[44][0], 1, 20, 10, "NaN"]),
  ]) {
    assert.throws(() =>
      closingPrices({ result: { [key]: bad }, error: [] }, symbol),
    );
  }
}
assert.equal((await dailyCloses({ method: "GET" }, "junk")).status, 404);
console.log(
  "Daily history excludes unfinished bars and rejects stale, gapped and malformed prices.",
);
import { watchTests } from "./test-watch.mjs";
await watchTests(db);
import "./test-strategies.mjs";
import "./test-fill-receipt.mjs";
await import("./test-outlook.mjs");
await import("./check-chart-edge.mjs");

await import("./test-book-session.mjs");
await import("./test-calendar.mjs");
import { byWeek } from "../public/myfinance/weekly.mjs";
assert.deepEqual(byWeek("2028-02-23", 8, [
  {date:"2028-02-23",amount:-1}, {date:"2028-02-29",amount:450},
  {date:"2028-02-29",amount:-1}, {date:"2028-03-01",amount:-199}
]),[
  {start:"2028-02-23",end:"2028-02-29",income:450,out:2},
  {start:"2028-03-01",end:"2028-03-01",income:0,out:199}
]);
for (const length of [28,29,30,31,60,90]) {
  const dated = Array.from({length}, (_,i) => ({
    date:new Date(Date.UTC(2027,2,1+i)).toISOString().slice(0,10), amount:i%3?-101:321
  }));
  const grouped = byWeek("2027-03-01",length,dated);
  assert.equal(grouped.reduce((n,v)=>n+v.income-v.out,0),dated.reduce((n,v)=>n+v.amount,0));
  assert.equal(grouped.at(-1).end,dated.at(-1).date);
}
assert.throws(()=>byWeek("2027-03-01",30,[{date:"2027-03-31",amount:1}]));
assert.throws(()=>byWeek("2027-03-01",30,[{date:"2027-03-01",amount:0.1}]));
