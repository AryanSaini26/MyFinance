import assert from "node:assert/strict";
import {
  apply,
  blank,
  portfolio,
  gross,
  quote,
  fromBook,
} from "../public/myfinance/ledger.mjs";
import { marketData } from "../worker/market.js";
export async function testAccount(req, a, a2, b) {
  const id = () => crypto.randomUUID();
  const month = "2026-12",
    plan = {
      type: "plan",
      month,
      income: 300000,
      goal: 60000,
      limits: [100000, 50000, 20000, 25000, 20000, 20000],
    };
  const expense = {
    type: "expense",
    id: id(),
    month,
    day: "2026-12-24",
    kind: 1,
    amount: 1200,
  };
  await req("account", 401);
  const save = (action, version = "new", status = 200, c = a) =>
    req("account", status, c, action, version);
  await save({ ...plan, income: 500 }, "new", 422);
  const first = await save(plan);
  await save(expense, "new", 412, a2);
  for (const bad of [
    { day: "2026-12-32" },
    { day: "2026-11-01" },
    { kind: 6 },
    { amount: -1 },
    { amount: 1.5 },
  ])
    await save({ ...expense, ...bad }, first.revision, 422);
  const x = await save(expense, first.revision, 200, a2);
  assert.equal((await save(expense, first.revision)).revision, x.revision);
  assert.deepEqual((await req("account", 200, b)).state, blank());
  const original = globalThis.fetch;
  let backup = false,
    stale = false,
    unavailable = false;
  const levels = [[{ px: "99", sz: "1000" }], [{ px: "100", sz: "1000" }]];
  globalThis.fetch = async (url, opt) => {
    if (unavailable) throw Error();
    if (backup) {
      if (!url.includes("api.kraken.com")) throw Error();
      const end = Math.floor(Date.now() / 900000) * 900;
      const rows = Array.from({ length: 97 }, (_, j) => [
        end + (j - 96) * 900,
        0,
        0,
        0,
        "200",
      ]);
      return Response.json({
        error: [],
        result: {
          ETHUSD: url.includes("Depth")
            ? { bids: [["199", "2"]], asks: [["200", "2"]] }
            : rows,
        },
      });
    }
    const body = JSON.parse(opt.body);
    if (body.type === "candleSnapshot") {
      const { startTime: t, interval: i, coin: s } = body.req;
      return Response.json(
        Array.from({ length: 96 }, (_, j) => ({
          s,
          i,
          t: t + j * 900000,
          c: "99",
        })),
      );
    }
    return Response.json({
      coin: body.coin,
      time: Date.now() - (stale ? 30000 : 0),
      levels,
    });
  };
  try {
    const trade = {
      type: "trade",
      symbol: "BTC",
      side: "buy",
      source: "Hyperliquid",
      units: 2000000,
      id: id(),
      reference: 100000000,
      px: 1,
    };
    stale = true;
    await save(trade, x.revision, 503);
    stale = false;
    for (const bad of [
      { units: -1 },
      { side: "sell" },
      { units: 1e9 },
      { units: 1.1e9 },
      { reference: 88000000 },
    ])
      await save({ ...trade, ...bad }, x.revision, 422);
    const [y, other] = await Promise.all([
      save(trade, x.revision),
      save(trade, x.revision, 200, a2),
    ]);
    assert.equal(y.revision, other.revision);
    assert.deepEqual(y.state, other.state);
    // Rechecking the committed decision must not depend on a fresh provider.
    unavailable = true;
    assert.equal((await save(trade, x.revision)).state.fills.length, 1);
    for (const change of [
      { units: 4000000 },
      { side: "sell", reference: 99000000 },
      { reference: 100100000 },
      { symbol: "ETH" },
      { source: "Kraken" },
      { thesis: "A different reason" },
    ]) {
      const conflict = await save({ ...trade, ...change }, x.revision, 409, a2);
      assert.match(conflict.error, /different request/);
    }
    const unchanged = await req("account", 200, a2);
    assert.equal(unchanged.revision, y.revision);
    assert.deepEqual(unchanged.state, y.state);
    unavailable = false;
    assert.equal(y.state.fills[0].px, 100000000);
    const sell = {
      ...trade,
      id: id(),
      side: "sell",
      reference: 99000000,
      units: 1000000,
    };
    const races = await Promise.allSettled([
      save(sell, y.revision),
      save({ ...sell, id: id() }, y.revision, 200, a2),
    ]);
    assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(races.find((r) => r.status === "rejected").reason.actual, 412);
    const z = await req("account", 200, a2);
    assert.equal(portfolio(z.state.fills).holdings.BTC.units, 1e6);
    const last = await save({ ...sell, id: id() }, z.revision);
    const p = portfolio(last.state.fills);
    assert.equal(p.cash, 999780);
    assert.equal(p.realized, -220);
    assert.equal(p.fees, 20);
    assert.equal(p.holdings.BTC.cost, 0);
    const note = {
      type: "note",
      id: trade.id,
      note: "Review the bid and the fee.",
    };
    const edited = await save(note, last.revision);
    const replayed = await req("account", 200, a2);
    assert.equal(replayed.state.fills[0].note, note.note);
    assert.equal(portfolio(replayed.state.fills).cash, p.cash);
    await save({ ...note, note: "stale change" }, last.revision, 412, a2);
    await save({ ...note, note: "a".repeat(161) }, edited.revision, 422);
    const reset = await save({ type: "reset" }, edited.revision);
    await save(trade, x.revision, 412, a2);
    assert.equal(reset.state.months[month].expenses.length, 1);
    assert.deepEqual(
      (await save({ type: "clear", month }, reset.revision)).state,
      blank(),
    );
    const get = (path) => marketData({ method: "GET" }, path);
    assert.equal((await get("NOPE/book")).status, 404);
    assert.equal((await get("BTC/book")).status, 200);
    assert.equal((await (await get("BTC/1D")).json()).points.length, 96);
    backup = true;
    const alt = await (await get("ETH/book")).json();
    assert.equal(alt.source, "Kraken");
    assert.equal(alt.ask, 200000000);
    assert.equal((await (await get("ETH/1D")).json()).points.length, 96);
    assert.equal((await get("ETH/1W")).status, 503);
    unavailable = true;
    assert.equal((await get("SOL/book")).status, 503);
    assert.throws(() => fromBook({ coin: "ETH", levels }, "BTC"));
    assert.throws(() =>
      quote("BTC", "Hyperliquid", Date.now(), 111, 100, 2, 1),
    );
    assert.equal(gross(5000, 1000000), 1);
    const many = Array.from({ length: 1000 }, (_, i) => ({
      ...trade,
      side: i % 2 ? "sell" : "buy",
      units: 500000,
      px: (100 + (i % 7)) * 1000000,
    }));
    const full = portfolio(many);
    assert.equal(full.holdings.BTC.units, 0);
    assert.equal(full.holdings.BTC.cost, 0);
    assert.equal(full.realized, full.cash - 1000000);
    assert.throws(
      () => apply({ fills: many, months: {} }, { ...trade, id: id() }, alt),
      /1,000 fills/,
    );
    assert.throws(() => apply(blank(), { ...expense, month: "constructor" }));
    console.log(
      "Verified monthly plans, two sessions, account isolation, CAS race, retry deduplication, server pricing, stale rejection, fees, basis, partial sales, Kraken fallback, 1,000 fills, reset and feed outages.",
    );
  } finally {
    globalThis.fetch = original;
  }
}
