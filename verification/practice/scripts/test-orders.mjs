import { personalQuote } from "../public/myfinance/iex.mjs";
import assert from "node:assert/strict";
import {
  apply,
  blank,
  portfolio,
  quote,
  fromBook,
} from "../public/myfinance/ledger.mjs";
import { free, match } from "../public/myfinance/orders.mjs";
import { pace } from "../public/myfinance/plans.mjs";
import { checkTape } from "../worker/classic.js";
import { measure, health } from "../worker/health.js";
import "./test-order-evidence.mjs";
export async function orderTests(req, a, a2, b, db) {
  const uuid = () => crypto.randomUUID();
  const t = Date.now(),
    q = (p, size = 100) => quote("BTC", "Hyperliquid", t, p - 1, p, size, size);
  const base = {
    type: "submit",
    symbol: "BTC",
    units: 1e6,
    kind: "limit",
    side: "buy",
    source: "Hyperliquid",
    stop: 0,
    limit: 98e6,
    id: uuid(),
  };
  const place = (s, a) => apply(s, a, q(100), t);
  // Before the first fill, an open buy still reserves cash across markets.
  const limit = { ...base, units: 100000, limit: 90000e6 };
  const book = q(91000);
  const pending = apply(blank(), limit, book, t);
  const unfilled = free(pending, "SOL");
  assert.equal(unfilled.total, 1000000);
  assert.equal(unfilled.reserved, 900450);
  assert.equal(unfilled.cash, 99550);
  assert.equal(unfilled.pending, 1);
  assert.deepEqual(free(apply(pending, limit, book, t)), unfilled);
  const cancelled = apply(pending, { type: "cancel", id: limit.id });
  assert.deepEqual(free(cancelled), free(blank()));
  const filled = free(match(pending, q(89000), t));
  assert.equal(filled.cash, 109555);
  assert.equal(filled.total, filled.cash);
  assert.equal(filled.reserved, 0);
  assert.equal(filled.pending, 0);
  let s = place(blank(), base);
  assert.equal(free(s, "BTC").cash, 990195);
  assert.equal(match(s, q(99), t), s);
  assert.throws(() =>
    place(s, { ...base, units: 101e6, limit: 100e6, id: uuid() }),
  );
  const saved = place(s, { ...base, id: uuid() });
  const one = match(saved, q(98, 1), t);
  assert.equal(one.fills.length, 1);
  s = match(s, q(97), t);
  assert.equal(s.fills[0].px, 97e6);
  const sell = {
    ...base,
    id: uuid(),
    side: "sell",
    kind: "stop-limit",
    stop: 96e6,
    limit: 95e6,
  };
  s = place(s, sell);
  assert.equal(free(s, "BTC").units, 0);
  assert.equal(free(s).reserved, 0, "an open sell locks units only");
  assert.throws(() => place(s, { ...sell, id: uuid() }));
  const triggered = match(s, q(92), t);
  assert.equal(triggered.orders.at(-1).status, "triggered");
  assert.equal(
    match(triggered, q(99), t),
    triggered,
    "conflicting same-time prices",
  );
  const recovered = match(triggered, { ...q(99), at: t + 1 }, t + 1);
  assert.equal(recovered.fills.at(-1).px, 98e6);
  assert.equal(portfolio(recovered.fills).holdings.BTC.units, 0);
  s = place(blank(), { ...base, kind: "stop", stop: 105e6, limit: 0 });
  assert.equal(match(s, q(110), t).fills[0].px, 110e6);
  assert.equal(match(s, q(110), t + 30000), s);
  assert.equal(match(s, q(110), t + 86400000).orders[0].status, "expired");
  assert.equal(
    apply(s, { type: "cancel", id: base.id }).orders[0].status,
    "cancelled",
  );
  assert.equal(
    fromBook(
      {
        coin: "xyz:NVDA",
        time: t,
        levels: [[{ px: 200, sz: 1 }], [{ px: 201, sz: 2 }]],
      },
      "NVDA",
    ).source,
    "trade[XYZ]",
  );
  const month = "2028-02",
    plan = {
      type: "plan",
      income: 300000,
      goal: 50000,
      limits: [0, 0, 0, 0, 0, 0],
      month,
    };
  const bill = {
    type: "bill",
    id: uuid(),
    month,
    kind: 1,
    day: month + "-29",
    amount: 10000,
  };
  s = apply(s, plan);
  s = apply(s, bill);
  assert.equal(s.orders.length, 1);
  assert.equal(pace(s.months[month], month, month + "-28").perDay, 120000);
  s = apply(s, { ...bill, type: "pay" });
  assert.equal(pace(s.months[month], month, month + "-28").perDay, 120000);
  assert.throws(() => apply(s, { ...bill, type: "pay" }));
  assert.equal(s.months[month].expenses.length, 1);
  const tape = [
    ...Array.from({ length: 320 }, () => ({ type: "tick" })),
    {
      type: "order",
      ticket: { symbol: "AAPL", kind: "market", side: "buy", qty: 10 },
      policy: 2,
    },
    { type: "tick", repeat: true },
  ];
  assert.throws(() => checkTape([{ type: "quote" }]));
  const slot = "classic0";
  await req(slot, 401);
  const savedBook = await req(slot, 200, a, tape, "new", "PUT");
  const again = await req(slot, 200, a2);
  assert.equal(again.events.length, 322);
  assert.equal(again.events.at(-1).repeat, true);
  assert.equal((await req(slot, 200, b)).events, null);
  assert.equal((await req("classic1", 200, a)).events, null);
  await req(slot, 412, a2, tape, "new", "PUT");
  await req(slot, 200, a, null, savedBook.version, "DELETE");
  assert.equal((await req(slot, 200, a2)).events, null);
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async (url, o) => {
      const { coin } = JSON.parse(o.body);
      return Response.json({
        coin,
        time: Date.now(),
        levels: [[{ px: 95, sz: 4 }], [{ px: 96, sz: 5 }]],
      });
    };
    const acct = await req("account", 200, a);
    const first = await req("account", 200, a, base, acct.revision);
    await req("account", 409, a2, { ...base, limit: 97e6 }, acct.revision);
    await req("account", 409, a2, { ...base, type: "trade" }, first.revision);
    assert.equal(
      (await req("account", 200, a2, base, acct.revision)).revision,
      first.revision,
    );
    const check = { type: "check", symbol: "BTC", source: "Hyperliquid" };
    const fill = await req("account", 200, a2, check, first.revision);
    assert.equal(fill.state.fills.length, 1);
    assert.equal(
      (await req("account", 200, a, base, first.revision)).revision,
      fill.revision,
    );
    await req("account", 409, a, { ...base, units: 2e6 }, fill.revision);
    assert.equal(
      (await req("account", 200, a, check, fill.revision)).unchanged,
      true,
    );
    await req("account", 200, a, { type: "reset" }, fill.revision);
  } finally {
    globalThis.fetch = orig;
  }
  const env = {
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          run: () => db.prepare(sql).run(...args),
          all: () => ({ results: db.prepare(sql).all(...args) }),
        }),
      }),
    },
  };
  const tasks = [];
  for (const status of [200, 401, 503])
    await measure("markets", () => new Response(null, { status }), env, {
      waitUntil: (p) => tasks.push(p),
    });
  await Promise.all(tasks);
  const report = await (await health({ method: "GET" }, env)).json();
  assert.equal(report.routes[0].requests, 3);
  assert.equal(report.routes[0].errors, 1);
  console.log(
    "Checked reservations, 24h expiry, gap fills, stop-limit recovery, size limits, two-device matching, bills, classic tapes and aggregate health.",
  );
}

const stamp = Date.now(),
  data = {
    feed: "iex",
    quotes: {
      AAPL: { bp: 134.26, ap: 134.3, t: new Date(stamp).toISOString() },
    },
  };
assert(personalQuote(data, "AAPL", stamp).current);
assert.equal(personalQuote(data, "AAPL", stamp + 16000).current, false);
assert.throws(() => personalQuote(data, "AMZN", stamp));
assert.throws(() => personalQuote({ ...data, feed: "wrong" }, "AAPL", stamp));
console.log(
  "IEX file checks passed for fresh, stale, absent and incorrect feeds.",
);
