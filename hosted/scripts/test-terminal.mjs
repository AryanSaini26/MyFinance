import assert from "node:assert/strict";
import {
  account,
  quote,
  submit,
  cancel,
  iex,
  replay,
  totals,
  reduce,
} from "../public/terminal/engine.mjs";
import { stream } from "../public/terminal/feed.mjs";
const q = (i, ask = 1000, asks = 3) => ({
  symbol: "S",
  bid: ask - 1,
  ask,
  asks,
  bids: 8,
  key: String(1000000000 + i),
  time: 1000000000 + i,
});
const order = (kind = "market", side = "buy", trigger = 0) => ({
  symbol: "S",
  side,
  kind,
  qty: 10,
  trigger,
});
const a = account("test");
quote(a, q(1));
assert.throws(() => submit(a, order("market", "sell"), 1));
submit(a, order("limit", "buy", 1000), 1);
quote(a, q(2, 1001));
assert.equal(a.cash, a.opening);
quote(a, q(3));
assert(!quote(a, q(3)));
assert(!quote(a, q(2)));
assert.equal(a.positions.S.qty, 3);
cancel(a, 1);
quote(a, q(4));
assert.equal(a.positions.S.qty, 3);
submit(a, { ...order("stop", "sell", 970), qty: 3 }, 1);
quote(a, q(5, 980));
assert.equal(a.positions.S.qty, 3);
quote(a, q(6, 901));
assert.equal(a.realized, -300);
assert.equal(a.cash, a.opening - 300);
const b = account("B");
quote(b, q(0));
submit(b, order(), 1);
submit(b, order(), 1);
quote(b, q(1, 1000, 12));
assert.deepEqual(
  b.orders.map((o) => o.left),
  [0, 8],
);
assert.equal(a.positions.S.qty, 0);
const m = {
  T: "q",
  S: "S",
  t: "2026-12-23T14:30:00.123456789Z",
  bp: 12.34,
  ap: 12.35,
  bs: 3,
  as: 5,
};
const now = Date.parse(m.t);
assert.equal(iex(m, now).key.slice(-9), "123456789");
assert.equal(iex(m, now).asks, 5);
assert.equal(iex(m, now + 15001), undefined);
const sockets = [];
class Fake {
  constructor(url) {
    sockets.push(this);
    assert.equal(url, "wss://stream.data.alpaca.markets/v2/iex");
  }
  sent = [];
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  emit(m) {
    this.onmessage({ data: JSON.stringify([m]) });
  }
  close() {
    this.onclose();
  }
}
let received = 0;
const end = stream(
  "PK" + "x".repeat(10),
  "x".repeat(16),
  ["S"],
  () => received++,
  () => {},
  Fake,
);
sockets.at(-1).emit({ T: "success", msg: "connected" });
sockets.at(-1).emit({ T: "success", msg: "authenticated" });
sockets.at(-1).emit({ T: "subscription" });
sockets.at(-1).emit({ ...m, t: new Date().toISOString() });
assert.deepEqual(
  sockets.at(-1).sent.map((x) => x.action),
  ["auth", "subscribe"],
);
end();
sockets.at(-1).emit({ ...m, t: new Date().toISOString() });
assert.equal(received, 1);
console.log(
  "Limit, stop, FIFO, cancellation, account isolation, stale quotes and mocked IEX handshake passed",
);
if (process.argv.includes("--bench")) {
  const events = [],
    ledger = account("bench");
  let balance = 1000000,
    units = 0,
    duplicates = 0;
  const take = (e) => {
    events.push(e);
    return reduce(ledger, e);
  };
  const start = performance.now();
  for (let i = 0; i < 100000; i++) {
    const ask = 1000 + (i % 117);
    const e = { type: "quote", q: q(i, ask, 10) };
    assert(take(e));
    if (i % 5 === 0) {
      assert.equal(take(e), false);
      duplicates++;
    }
    if (i % 100 === 0 || i % 100 === 50) {
      const side = i % 100 === 0 ? "buy" : "sell";
      take({ type: "order", ticket: order("market", side), time: e.q.time });
    } else if (i % 100 === 1) {
      balance -= ask * 10;
      units += 10;
    } else if (i % 100 === 51 || i % 100 === 52) {
      const amount = i % 100 === 51 ? 8 : 2;
      balance += (ask - 1) * amount;
      units -= amount;
    }
    assert.equal(ledger.cash, balance);
    assert.equal(ledger.positions.S?.qty || 0, units);
  }
  const elapsed = performance.now() - start;
  assert.deepEqual(replay("bench", events), ledger);
  assert.equal(new Set(ledger.fills.map((f) => f.id)).size, 3000);
  assert.equal(totals(ledger).equity, balance);
  console.log(
    JSON.stringify({
      quotes: 100000,
      duplicates,
      fills: ledger.fills.length,
      endingCashCents: balance,
      elapsedMs: Math.round(elapsed),
      replay: "identical",
    }),
  );
}
// The two exits share one reservation. Neither can consume the entry quote.
{
  const book = account("paired");
  const events = [];
  function run(e) {
    events.push(e);
    return reduce(book, e);
  }
  const send = (i, ask, asks = 50, bids = 50) =>
    run({ type: "quote", q: { ...q(i, ask, asks), bids } });
  send(0, 1000);
  run({ type: "alert", symbol: "S", at: 1100 });
  run({
    type: "order",
    time: 1,
    ticket: { ...order(), exits: { stop: 950, target: 1100 } },
  });
  send(1, 1000, 4);
  assert.equal(book.positions.S.qty, 4);
  assert.equal(book.orders.length, 3);
  assert.throws(
    () => submit(book, { ...order("market", "sell"), qty: 1 }, 1),
    /free shares/,
  );
  send(2, 1000, 6);
  assert.equal(book.orders.length, 5);
  send(3, 1105, 10, 2);
  assert.equal(book.orders[1].left, 2);
  assert.equal(book.alerts[0].price, 1104);
  assert.equal(send(3, 1105), false);
  send(4, 930);
  assert.equal(book.positions.S.qty, 0);
  assert.equal(book.orders.filter((o) => o.status === "open").length, 0);
  assert.equal(book.alerts[0].price, 1104);
  assert.equal(book.cash, book.opening + 2 * 104 - 8 * 71);
  assert.deepEqual(replay("paired", events), book);
}
{
  const book = account("limit");
  quote(book, q(0));
  submit(book, { ...order("stop-limit", "buy", 1020), limit: 1030 }, 1);
  quote(book, q(1, 1100));
  assert.equal(book.orders[0].armed, true);
  assert.equal(book.fills.length, 0);
  quote(book, q(2, 1010, 10));
  assert.equal(book.positions.S.qty, 10);
  submit(book, { ...order("market", "sell"), tif: "ioc" }, 1);
  quote(book, q(3));
  assert.equal(book.positions.S.qty, 2);
  assert.equal(book.orders[1].status, "expired");
  quote(book, q(4));
  assert.equal(book.positions.S.qty, 2);
  submit(book, { ...order("limit", "buy", 900), tif: "ioc" }, 1);
  quote(book, q(5));
  quote(book, q(6, 800));
  assert.equal(book.positions.S.qty, 2);
  assert.throws(() =>
    submit(book, { ...order(), exits: { target: 600, stop: 500 } }, 1),
  );
  assert.throws(() =>
    submit(book, { ...order("stop", "buy", 1000), tif: "ioc" }, 1),
  );
  submit(book, { ...order(), exits: { target: 1050, stop: 750 } }, 1);
  quote(book, q(7, 800, 10));
  cancel(book, book.orders.at(-1).id);
  assert.equal(book.orders.at(-2).status, "cancelled");
  submit(book, { ...order("market", "sell"), qty: 12 }, 1);
  reduce(book, { type: "cancelAll" });
  assert.ok(book.orders.every((o) => o.status !== "open"));
}
console.log(
  "Bracket quantities, reservation, OCO reversal, stop-limit gap, IOC expiry, alerts, cancels and replay passed",
);
{
  const book = account("costs");
  quote(book, q(1, 1000));
  submit(book, { ...order("limit", "buy", 1001), slip: 5, fee: 2 }, 1);
  quote(book, q(2, 1000, 10));
  assert.equal(book.fills[0].price, 1001);
  assert.equal(book.fills[0].fee, 20);
  assert.equal(book.fills[0].slippage, 10);
  assert.equal(book.cash, book.opening - 10030);
  submit(book, { ...order("market", "sell"), slip: 2, fee: 1 }, 1);
  quote(book, q(3, 1101));
  quote(book, q(4, 1101));
  assert.equal(book.realized, 940);
  assert.equal(book.cash, book.opening + book.realized);
  assert.throws(() => submit(book, { ...order(), fee: -1 }, 1));
  assert.throws(() => submit(book, { ...order(), slip: 0.5 }, 1));
}
console.log("Fees, limit protection, slippage and realized P&L reconciled");

import {
  cleanBars,
  csv,
  windowOf,
  change,
  simulate,
  intersect,
  headlines,
  assets,
  pathOf,
  request,
} from "../public/terminal/returns.mjs";
{
  const d = csv(
    "date,close\n2023-12-29,100\n2024-01-31,120\n2024-02-29,90\n2024-03-31,110",
  );
  assert.deepEqual(windowOf(d, "All"), d);
  assert.equal(windowOf(d.slice(0, 1), "All"), null);
  assert.equal(windowOf(d, "1M")[0].d, "2024-02-29");
  assert.equal(windowOf(d, "YTD")[0].d, "2023-12-29");
  assert.equal(windowOf(d, "1Y"), null);
  assert.equal(windowOf(d, "1D"), null);
  assert.ok(Math.abs(change(d) - 10) < 1e-9);
  const r = simulate(d, 100);
  assert.equal(r.drawdown, -25);
  assert.equal(r.cost, 400);
  assert.equal(r.lump, 440);
  assert.equal(r.missing, 0);
  assert.equal(intersect(d, d.slice(1)).length, 3);
  assert.throws(() => simulate(d, -1));
  assert.throws(() => csv("date,close\n2024-02-30,50"));
  assert.throws(() =>
    cleanBars([
      { t: "2024-01-01", c: 10 },
      { t: "2024-01-01", c: 20 },
    ]),
  );
  assert.equal(
    assets([
      { symbol: "ABC", class: "us_equity", name: "Test", status: "active" },
      { symbol: "Z", class: "us_equity", name: "Other", status: "inactive" },
    ]).length,
    1,
  );
  assert.match(pathOf("BTC/USD"), /BTC%2FUSD/);
  assert.match(pathOf("GLD"), /feed=iex/);
  assert.throws(() => pathOf("../path"));
  const item = {
    id: 1,
    headline: "Test",
    created_at: "2025-01-01",
    url: "https://example.com/",
    symbols: ["MSFT"],
  };
  assert.equal(
    headlines(
      { news: [item, item, { ...item, id: 2, url: "javascript:alert(1)" }] },
      "MSFT",
    ).length,
    1,
  );
  assert.equal(headlines({ news: [item] }, "TSLA").length, 0);
  await assert.rejects(
    request(
      "https://api.gold-api.com/price/XAG",
      new AbortController().signal,
      {},
    ),
  );
  console.log(
    "Price performance, leap days, common sessions, monthly purchases, data boundaries and news passed.",
  );
}
import {
  quote as snapshot,
  fresh as eligible,
  ledger as fractional,
} from "../public/terminal/holdings.mjs";
{
  const at = Date.now(),
    q = snapshot("BTC/USD", {
      quotes: { "BTC/USD": { bp: 99, ap: 100, t: new Date(at).toISOString() } },
    });
  assert.equal(eligible(q, at + 30001), false);
  const buy = { q, buy: true, amount: 10000, at },
    sell = { ...buy, buy: false, amount: 0 };
  const partial = { ...sell, amount: 4950 };
  const b = fractional([buy, partial, sell]);
  assert.equal(b.cash, 999900);
  assert.equal(b.realized, -100);
  assert.equal(b.holdings.get(q.s).qty, 0n);
  assert.throws(() => fractional([sell]));
  assert.throws(() => fractional([{ ...buy, amount: 1000001 }]));
  assert.throws(() => fractional([{ ...buy, at: at + 30001 }]));
  assert.throws(() =>
    snapshot("XAU", {
      symbol: "XAG",
      currency: "USD",
      price: 50,
      updatedAt: new Date(at).toISOString(),
    }),
  );
  const gold = snapshot("XAU", {
    symbol: "XAU",
    currency: "USD",
    price: 3200,
    updatedAt: new Date(at).toISOString(),
  });
  assert.equal(
    fractional([
      { ...buy, q: gold },
      { ...sell, q: gold },
    ]).cash,
    1000000,
  );
  assert.equal(eligible(gold, at + 120001), false);
  console.log(
    "Fractional crypto and metal simulation, spread, stale quotes, cost basis, oversell and cash checks passed",
  );
}
import {
  importSeries,
  venue,
  alphaRows,
  adjusted,
  canadianBars,
} from "../public/terminal/markets.mjs";
import { relation } from "../public/terminal/history.mjs";
{
  assert.deepEqual(venue("RY.TO"), { tv: "TSX:RY", av: "RY.TRT" });
  assert.equal(venue("ABC.V").tv, "TSXV:ABC");
  assert.throws(() => venue("RY.TO/"));
  const d = importSeries(
    "date,close,dividend\n2025-01-02,100,0\n2025-02-03,98,2\n2025-03-03,100,0",
  );
  assert.equal(change(d.price), 0);
  assert.ok(Math.abs(change(d.total) - (100 * 2) / 98) < 1e-9);
  assert.ok(
    Math.abs(simulate(d.total, 100).value - ((10000 / 98) * 2 + 100)) < 1e-7,
  );
  assert.throws(() => adjusted(d.price, [{ date: "2025-01-25", amount: 1 }]));
  assert.throws(() =>
    importSeries("date,close,dividend,adjusted_close\n2025-01-01,1,2,3"),
  );
  assert.throws(() =>
    importSeries("date,close,dividend\n2025-01-01,50,1\n2025-01-01,50,1"),
  );
  assert.equal(
    importSeries("Date,Close,Adj Close\n2025-01-01,100,80\n2025-02-01,100,100")
      .total[0].p,
    80,
  );
  assert.equal(relation([1], [1]), "same");
  assert.equal(relation([1], [1, 2]), "behind");
  assert.equal(relation([1, 2], [1]), "ahead");
  assert.equal(relation([1, 3], [1, 2]), "fork");
  const result = {
    "Meta Data": { "2. Symbol": "SHOP.TRT" },
    "Time Series (Daily)": {
      "2025-01-01": { "4. close": "100" },
      "2025-01-02": { "4. close": "99" },
    },
  };
  assert.throws(() => alphaRows(result, "TD.TO"));
  const old = globalThis.fetch;
  try {
    globalThis.fetch = async (url) =>
      Response.json(
        String(url).includes("DIVIDENDS")
          ? {
              symbol: "SHOP.TRT",
              data: [{ ex_dividend_date: "2025-01-02", amount: "1" }],
            }
          : result,
      );
    const bars = await canadianBars(
      "SHOP.TO",
      "fixture",
      new AbortController().signal,
    );
    assert.ok(Math.abs(change(bars.total)) < 1e-9);
  } finally {
    globalThis.fetch = old;
  }
  for (let i = 1; i <= 1000; i++) {
    const price = 50 + i,
      distribution = i / 100;
    const x = adjusted(
      [
        { d: "2025-01-01", p: price },
        { d: "2025-01-02", p: price - distribution },
      ],
      [{ date: "2025-01-02", amount: distribution }],
    );
    assert.ok(Math.abs(change(x)) < 1e-9);
  }
  console.log(
    "Exchange mapping, cash reinvestment, adjusted inputs, 1,000 ex-dividend scenarios and history conflict checks passed.",
  );
}
await import("./test-production.mjs");

import { risk, round } from "../public/terminal/lens.mjs";
{
  const rows = [100, 120, 90, 110, 120, 105].map((p, d) => ({ p, d }));
  const result = risk(rows);
  assert.equal(result.worst, -25);
  assert.equal(result.peak, 1);
  assert.equal(result.trough, 2);
  assert.equal(result.recovered, 4);
  assert.equal(risk(rows.slice(0, 4)).recovered, -1);
  assert.equal(risk(rows.slice(0, 2)).worst, 0);
  assert.equal(risk([{ p: 0 }]), null);
  assert.equal(round(rows), null);
  const prices = Array.from({ length: 62 }, (_, i) => ({
    p: i < 41 ? 100 : 200,
    d: i,
  }));
  const first = round(prices, () => 0);
  assert.equal(first.past.length, 40);
  assert.equal(first.past.at(-1).d, 39);
  assert.equal(first.after.change, 100);
  assert.equal(round(prices, () => 0.999).after.change, 0);
  const alternate = prices.map((x) => (x.d < 40 ? x : { ...x, p: 50 }));
  assert.deepEqual(first.past, round(alternate, () => 0).past);
  console.log(
    "Drawdown, recovery dates, blind entry and hidden future checks passed",
  );
}

import {
  study,
  prepareStudy,
  sampleSeries,
  validateSeries,
} from "../public/terminal/strategy.mjs";
{
  const prices = sampleSeries(),
    run = prepareStudy(prices);
  for (const rule of [0, 1, 2, 3]) {
    const full = run(rule, 5, "full"),
      later = run(rule, 5, "late"),
      early = run(rule, 5, "early");
    assert.equal(early.dates.at(-1), later.dates[0]);
    assert.equal(later.values[0], 100);
    assert.equal(full.dates.length, 340);
    assert.ok(full.change <= run(rule, 0, "full").change);
    const future = prices.map((r, i) => (i >= 180 ? { ...r, p: 80 } : r));
    const changed = study(future, rule);
    assert.deepEqual(changed.values.slice(0, 160), full.values.slice(0, 160));
    assert.deepEqual(
      changed.events.filter((e) => e.index <= 160).map((e) => e.side),
      full.events.filter((e) => e.index <= 160).map((e) => e.side),
    );
    for (const e of full.events) {
      assert.equal(full.dates[e.index - 1], e.signal);
      assert.equal(full.dates[e.index], e.fill);
    }
  }
  const flat = prices.map((r) => ({ ...r, p: 100.1 }));
  for (const rule of [0, 1, 2])
    assert.equal(study(flat, rule).events.length, 0);
  const sample = prices
    .slice(0, 42)
    .map((r, i) => ({ ...r, p: i <= 21 ? 100 : i === 22 ? 80 : 110 }));
  const held = study(sample, 3, 0);
  assert.equal(held.trough, 2);
  assert.equal(held.recovery, 3);
  assert.equal(held.values[1], 100);
  assert.ok(Math.abs(study(sample, 3, 50).values[1] - 99.5) < 1e-8);
  const gap = prices.map((r, i) => ({ ...r, p: i < 21 ? i + 1 : 100 }));
  assert.equal(study(gap, 0, 0).values[1], 100);
  assert.equal(study(gap, 0, 0).events[0].index, 1);
  assert.equal(study(flat, 3, 5).recovery, -1);
  for (const bad of [
    prices.slice(0, 41),
    [...prices, prices.at(-1)],
    [...prices].reverse(),
    Array(10001).fill(prices[0]),
    ...[
      { d: "2024-02-30", p: 100 },
      { d: "2025-01-01", p: Infinity },
      { d: "2025-01-01", p: 0 },
    ].map((r) => [...prices, r]),
  ])
    assert.throws(() => validateSeries(bad));
  for (const args of [
    [4, 5, "full"],
    [0, 5, "unknown"],
    [0, -1, "early"],
  ])
    assert.throws(() => run(...args));
  console.log(
    "Verified close-only signals, price gaps, chronological splits, recovery, costs and invalid inputs",
  );
  if (process.argv.includes("--bench")) {
    const history = Array.from({ length: 10000 }, (_, i) => ({
      d: new Date(Date.UTC(1990, 0, i + 1)).toISOString().slice(0, 10),
      p: 90 + Math.sin(i / 23) + i / 1000,
    }));
    const elapsed = [];
    for (let i = 0; i < 12; i++) {
      const t = performance.now(),
        execute = prepareStudy(history);
      for (const j of [0, 1, 2, 3]) execute(j, 5, "full");
      for (const j of [0, 3]) {
        execute(j, 10, "full");
        execute(j, 5, "early");
        execute(j, 5, "late");
      }
      if (i >= 2) elapsed.push(performance.now() - t);
    }
    elapsed.sort((a, b) => a - b);
    console.log(
      "10,000 closes, validation + 10 model runs without rendering, median of 10:",
      ((elapsed[4] + elapsed[5]) / 2).toFixed(1),
      "ms",
    );
  }
}
