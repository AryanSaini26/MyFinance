import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
fs.mkdirSync("work", { recursive: true });
buildSync({
  entryPoints: ["lib/quotes.ts"],
  platform: "node",
  bundle: true,
  outfile: "work/market.cjs",
});
const { publicChain, deribit, history, alpacaChain, market, filings } =
  createRequire(import.meta.url)("../work/market.cjs");
const demo = {
  s: "ok",
  strike: [175, 175, 245],
  side: ["call", "put", "put"],
  bid: [3, 0, 9],
  ask: [4, 2, 2],
  expiration: [1800046800, 1800046800, 1800046800],
  updated: [1797541200, 1797541200, 1797541200],
  underlyingPrice: [176, 176, 176],
  optionSymbol: ["A", "B", "C"],
};
const book = publicChain(demo);
assert.equal(book.length, 2);
assert.equal(book[0].mid, 3.5);
assert.equal(book[1].mid, null);
assert.equal(book[0].at.slice(0, 10), "2026-12-17");
assert.throws(() => publicChain({ s: "no_data" }));
assert.throws(() => history({ s: "ok", t: [123], c: [-9] }));
const d = deribit({
  result: [
    {
      instrument_name: "BTC-26MAR27-82000-C",
      underlying_price: 46719,
      creation_timestamp: 1797743271477,
      mark_iv: 60.21,
      mark_price: 0.005,
      ask_price: 0.006,
      bid_price: 0.005,
    },
  ],
});
assert.equal(d[0].strike, 82000);
assert.equal(d[0].expiry, "2027-03-26");
assert.equal(d[0].iv, 0.6021);
const a = alpacaChain(
  {
    snapshots: {
      AAPL270115P00320000: {
        latestQuote: { bp: 3.22, ap: 3.32, t: "2026-12-18T20:30:00Z" },
        greeks: { delta: -0.4 },
      },
    },
  },
  325,
);
assert.equal(a[0].expiry, "2027-01-15");
assert.equal(a[0].side, "put");
assert.equal(a[0].strike, 320);
assert.equal(a[0].delta, -0.4);
assert.equal(
  (await market(new URL("https://example.org/api/market?symbol=../X"), {}))
    .status,
  400,
);
assert.equal(
  (
    await market(
      new URL("https://example.org/api/market?symbol=AAPL&mode=alpaca"),
      {},
    )
  ).status,
  409,
);
const f = filings(
  {
    filings: {
      recent: {
        accessionNumber: ["0000320193-26-000123", "bad"],
        primaryDocument: ["apple.htm", "evil.htm"],
        filingDate: ["2026-10-01", "2026-10-01"],
        form: ["10-K", "8-K"],
      },
    },
  },
  "0000320193",
);
assert.equal(f.length, 1);
assert.equal(
  f[0].url,
  "https://www.sec.gov/Archives/edgar/data/320193/000032019326000123/apple.htm",
);
console.log(
  "Quote, option, timestamp, filing safety and invalid request checks passed",
);
buildSync({
  entryPoints: ["lib/market.ts", "lib/planning.ts", "lib/timeline.ts"],
  platform: "node",
  bundle: true,
  outdir: "work/check",
  outExtension: { ".js": ".cjs" },
});
const req = createRequire(import.meta.url);
const { settlement, holdings, payoff } = req("../work/check/market.cjs");
const { recoveryHorizon } = req("../work/check/planning.cjs");
const { recurring } = req("../work/check/timeline.cjs");
const position = holdings(
  "2026-01-01,ABC,BUY,1.25,10\n2026-01-02,ABC,SELL,0.25,12\n2026-01-03,ABC,SPLIT,2,0\n2026-01-04,ABC,DIV,2,0.25\n2026-01-05,ABC,MARK,2,7",
)[0];
assert.deepEqual(position, {
  symbol: "ABC",
  units: "2",
  basis: "10.00",
  value: "14.00",
  gain: "4.00",
  realized: "0.50",
  income: "0.50",
});
assert.throws(() =>
  holdings("2026-01-01,ABC,BUY,0.1111111,10\n2026-01-02,ABC,MARK,0.1111111,12"),
);
assert.equal(
  holdings("2026-01-01,ABC,BUY,0.005,1\n2026-01-02,ABC,MARK,0.005,1")[0].value,
  "0.01",
);
assert.equal(settlement(true, false, 25, 30, 2, 0, 150).required, 50);
assert.equal(settlement(false, false, 25, 20, 2, 4500, 0).shortfall, 500);
assert.equal(settlement(false, false, 25, 20, 2, 4500, 0).units, 200);
assert.equal(settlement(false, false, 25, 25, 2, 4500, 0).active, false);
for (const call of [false, true])
  for (const long of [false, true])
    for (const end of [0, 98, 100, 102, 799]) {
      const d = settlement(call, long, 100, end, 3, 0, 0);
      assert.equal(
        d.amount + d.units * end + (long ? -1 : 1) * 3 * 100 * 5 - 2,
        payoff(call, long, 100, 5, end, 3, 2),
      );
    }
const p = {
  years: 1,
  costMonth: 1,
  cost: "0",
  target: "2300",
  start: "2026-01",
  includeGoals: true,
  inflationBps: 0,
};
const shock = {
  start: 0,
  monthly: 100,
  annual: 0,
  sigma: 0.3,
  crash: 0,
  at: 0,
  gap: 0,
  rent: 0,
  extra: 0,
  seed: 1,
};
assert.equal(recoveryHorizon(p, [], shock), 2);
assert.equal(recoveryHorizon({ ...p, inflationBps: 500 }, [], shock), 3);
assert.equal(
  recoveryHorizon(
    p,
    [{ due_month: "2027-12", target: "300", saved: "0" }],
    shock,
  ),
  3,
);
assert.equal(recoveryHorizon({ ...p, cost: "101" }, [], shock), null);
const bills = [1, 2, 3].map((i) => ({
  id: String(i),
  account_id: "a",
  description: "Power",
  amount: String(-95 - 5 * i),
  date: "2026-0" + i + "-01",
  pending: false,
}));
assert.equal(recurring(bills, "2026-03-25")[0].high, 110);
assert.equal(
  recurring(
    [...bills.slice(0, 2), { ...bills[2], amount: "-165" }],
    "2026-03-25",
  ).length,
  0,
);
assert.equal(
  recurring(
    [...bills.slice(0, 2), { ...bills[2], account_id: "b" }],
    "2026-03-25",
  ).length,
  0,
);
const early = bills.map((bill, i) => ({
  ...bill,
  date: ["2026-01-15", "2026-02-15", "2026-03-14"][i],
}));
const [suggestion] = recurring(early, "2026-03-15");
assert.equal(suggestion.date, "2026-04-15");
assert.deepEqual(
  suggestion.evidence,
  early.map(({ date, amount }) => ({ date, amount })),
);
const fixed = bills.map((x) => ({ ...x, amount: "-80" }));
const other = bills.map((x) => ({
  ...x,
  date: x.date.slice(0, 8) + "06",
  id: x.id + "b",
  amount: "-88",
}));
assert.deepEqual(
  recurring([...fixed, ...other], "2026-03-07")
    .map((x) => x.date)
    .sort(),
  ["2026-04-01", "2026-04-06"],
);
const variable = [...fixed.slice(0, 2), { ...fixed[2], amount: "-96.00" }];
assert.equal(recurring(variable, "2026-03-07").length, 1);
assert.equal(
  recurring(
    [...variable.slice(0, 2), { ...variable[2], amount: "-96.01" }],
    "2026-03-07",
  ).length,
  0,
);
const credential = {
  APCA_API_KEY_ID: "fixture-key",
  APCA_API_SECRET_KEY: "fixture-secret",
};
const direct = global.fetch;
global.fetch = async (url, opts) => {
  if (url.startsWith("https://data.alpaca.markets/")) {
    assert.equal(opts.redirect, "manual");
    assert.equal(
      opts.headers["APCA-API-SECRET-KEY"],
      credential.APCA_API_SECRET_KEY,
    );
    if (url.includes("bars?"))
      return Response.json({
        bars: [
          { t: "2026-12-17T00:00:00Z", o: 100, h: 104, l: 99, c: 101, v: 6000 },
        ],
      });
    if (url.includes("snapshots/"))
      return Response.json({
        snapshots: {
          AAPL270115P00320000: {
            latestQuote: { bp: 3.22, ap: 3.32, t: "2026-12-18T20:30:00Z" },
          },
        },
      });
    return Response.json({
      latestTrade: { p: 104, t: "2026-12-18T20:30:00Z" },
    });
  }
  assert.equal(opts.headers["APCA-API-SECRET-KEY"], undefined);
  return Response.json({ filings: { recent: { form: [] } } });
};
const connected = await (
  await market(
    new URL("https://example.org/api/market?symbol=AAPL&mode=alpaca"),
    credential,
  )
).json();
assert.equal(connected.options[0].ask, 3.32);
assert.equal(connected.price, 104);
assert.equal(connected.stock[0].close, 101);
assert.equal(connected.stock[0].high, 104);
assert.equal(connected.stock[0].low, 99);
assert(!JSON.stringify(connected).includes("fixture-secret"));
global.fetch = direct;
console.log(
  "Fractional accounting, 20 option settlement scenarios, bills, recovery and mock authenticated feeds passed",
);
buildSync({
  entryPoints: ["lib/paper-options.ts"],
  platform: "node",
  bundle: true,
  outfile: "work/paper.cjs",
});
const { liquidation, papers } = req("../work/paper.cjs");
const row = papers.parse([
  {
    id: "1",
    symbol: "AAPL",
    code: book[0].code,
    source: "A",
    at: book[0].at,
    expiry: book[0].expiry,
    side: book[0].side,
    strike: book[0].strike,
    long: true,
    price: 4,
    qty: 2,
    fee: 0.65,
    term: 30,
  },
])[0];
assert.equal(liquidation(row, book, "A").net, -201.3);
assert.equal(
  liquidation({ ...row, long: false, price: 3 }, book, "A").net,
  -201.3,
);
assert.equal(
  liquidation(row, [{ ...book[0], bid: 5, ask: 6 }], "A").net,
  198.7,
);
assert.equal(liquidation(row, book, "B"), null);
assert.equal(
  liquidation(row, [{ ...book[0], at: "2020-03-20T00:00:00.000Z" }], "A"),
  null,
);
assert.equal(liquidation(row, [{ ...book[0], bid: null }], "A"), null);
assert.equal(
  liquidation({ ...row, closed: liquidation(row, book, "A") }, [], "B").net,
  -201.3,
);
console.log(
  "Paper journal entry, close, mark, missing bid and source/date protections passed",
);

const { bars, fixture, practice } = req("../work/check/market.cjs");
const { candles } = req("../work/market.cjs");
const sample = (open = 100, high = 102, low = 98, close = 100) => ({
  day: "2025-01-01",
  open,
  high,
  low,
  close,
});
const basic = (side, extras = {}) => ({ side, units: 2, note: "", ...extras });
const buy = basic("Buy"),
  sell = basic("Sell"),
  wait = basic("Wait");
const exits = basic("Wait", { protect: { stop: 95, target: 105 } });
const session = (
  orders,
  first = sample(),
  second = sample(),
  third = sample(),
  slip = 0,
) =>
  practice(
    [sample(), sample(), first, second, third].map((b, i) => ({
      ...b,
      day: "2025-01-0" + (1 + i),
    })),
    orders,
    2000,
    1,
    slip,
    1,
  );
const outcome = (...args) => session(...args).audit.at(-1);
const instruction = (side, kind, trigger) => basic(side, { kind, trigger });

assert.equal(session([buy]).cash, 1799);
assert.equal(session([buy]).unrealized, -1);
assert.equal(outcome([sell]).status, "Insufficient units");
assert.equal(
  outcome([basic("Buy", { units: 200 })]).status,
  "Insufficient cash",
);
assert.equal(session([buy, sell]).realized, -2);
assert.equal(
  session([buy, basic("Sell", { units: 1 }), basic("Sell", { units: 1 })])
    .realized,
  -3,
);
assert.equal(session([buy, sell]).fees, 2);
assert.equal(outcome([instruction("Buy", "Limit", 99)]).price, 99);
assert.equal(
  outcome([instruction("Buy", "Limit", 98)], sample(), sample(), sample(), 50)
    .price,
  98,
);
assert.equal(outcome([instruction("Buy", "Limit", 97)]).status, "Expired");
assert.equal(
  session(
    [instruction("Buy", "Limit", 97), wait],
    sample(),
    sample(90, 92, 89, 91),
  ).units,
  0,
);
assert.equal(outcome([instruction("Buy", "Limit", 103)]).price, 100);
assert.equal(
  outcome([instruction("Buy", "Stop", 101)], sample(111, 112, 110, 111)).price,
  111,
);
assert.equal(
  outcome([instruction("Buy", "Stop", 101)], sample(), sample(), sample(), 100)
    .price,
  102.01,
);
assert.equal(
  outcome(
    [buy, instruction("Sell", "Limit", 102)],
    sample(),
    sample(),
    sample(),
    100,
  ).price,
  102,
);
assert.equal(outcome([buy, instruction("Sell", "Stop", 99)]).price, 99);
assert.equal(
  outcome([buy, instruction("Sell", "Stop", 99)], sample(), sample(90, 111, 85))
    .price,
  90,
);
assert.equal(
  outcome([buy, exits], sample(), sample(100, 105, 95)).reason,
  "Both touched · stop first",
);
assert.equal(outcome([buy, exits], sample(), sample(110, 115, 90)).price, 110);
assert.equal(outcome([buy, exits], sample(), sample(90, 115, 90)).price, 90);
assert.equal(outcome([buy, exits], sample(), sample(100, 106, 96)).price, 105);
assert.deepEqual(session([buy, exits]).active, exits.protect);
assert.equal(
  session([buy, exits, wait], sample(), sample(), sample(100, 101, 89)).active,
  null,
);
assert.equal(
  session([buy, exits, wait], sample(), sample(), sample(100, 101, 89))
    .realized,
  -12,
);
assert.equal(
  session(
    [buy, exits, basic("Wait", { cancel: true })],
    sample(),
    sample(),
    sample(100, 101, 89),
  ).units,
  2,
);
assert.equal(
  session(
    [buy, exits, wait],
    sample(),
    sample(100, 106, 96),
    sample(100, 101, 89),
  ).fees,
  2,
);
assert.throws(() => session([buy, exits, sell]));
assert.throws(() => session([exits]));
assert.throws(() => session([instruction("Buy", "Stop", 99)]));
assert.throws(() =>
  session([buy, basic("Wait", { protect: { stop: 100, target: 103 } })]),
);
assert.throws(() => session([buy, wait, wait, wait]));
assert.throws(() => session([instruction("Buy", "Limit", NaN)]));
assert.throws(() => session([instruction("Buy", "Limit", 99.001)]));
assert.throws(() => session([basic("Wait", { cancel: true })]));
const limited = bars(
  "date,open,close\n2025-01-01,1,1\n2025-01-02,1,1\n2025-01-03,2,2",
);
assert.equal(practice(limited, [buy, sell], 1000, 1, 0, 100).realized, 198);
assert.throws(() =>
  practice(limited, [instruction("Buy", "Limit", 1)], 1000, 1, 0, 1),
);
const fullCSV =
  "date,open,high,low,close\n2025-01-01,1,3,1,2\n2025-01-02,1,3,1,2\n2025-01-03,1,3,1,2";
assert.equal(bars(fullCSV)[1].high, 3);
assert.throws(() => bars(fullCSV.replace(",3,1,2", ",1,1,2")));
assert.throws(() => bars(fullCSV.replace(",3,1,2", ",3,2,2")));
assert.throws(() => bars(fullCSV.replace(",3,1,2", ",2")));
assert.equal(candles([sample()])[0].low, 98);
assert.equal(candles([sample(100, 99, 97)])[0].high, undefined);
assert.equal(
  history({ s: "ok", t: [1735689600], o: [10], h: [12], l: [8], c: [9] })[0]
    .high,
  12,
);
const unrevealed = sample(110, 130, 90, 105);
assert.deepEqual(
  session([buy]),
  session([buy], sample(), unrevealed, unrevealed),
);
assert.deepEqual(
  session([buy, exits]),
  session([buy, exits], sample(), sample(), unrevealed),
);

// Exercise both order directions across all 5,000 bars with an independent
// cash check. Portfolio identity includes fees, partial closes and open P&L.
const seed = fixture();
const dataset = Array.from({ length: 5000 }, (_, index) => ({
  ...seed[index % seed.length],
  day: new Date(Date.UTC(2000, 0, 1 + index)).toISOString().slice(0, 10),
}));
const actions = Array.from({ length: 4970 }, (_, i) => {
  const ref = dataset[i + 29].close;
  const kind = ["Market", "Limit", "Stop"][i % 3];
  const side = i % 4 < 2 ? "Buy" : "Sell";
  const trigger =
    Math.round((ref + (side === "Buy" ? 0.35 : -0.35)) * 100) / 100;
  return basic(side, { units: (i % 11) + 1, kind, trigger });
});
const longRun = practice(dataset, actions, 100000, 0.65, 5, 1);
let independentCash = 10000000,
  owned = 0,
  filled = 0;
for (const [i, row] of longRun.audit.entries()) {
  assert.equal(row.day, dataset[i + 30].day);
  assert.equal(row.signal, dataset[i + 29].day);
  if (row.status === "Filled") {
    filled++;
    const signed = row.side === "Buy" ? row.qty : -row.qty;
    independentCash -= signed * Math.round(row.price * 100) + 65;
    owned += signed;
    if (actions[i].kind === "Limit")
      assert(
        row.side === "Buy"
          ? row.price <= actions[i].trigger
          : row.price >= actions[i].trigger,
      );
  } else assert.equal(row.price, null);
  assert.equal(independentCash, Math.round(row.cash * 100));
  assert.equal(owned, row.units);
  assert(owned >= 0 && independentCash >= 0);
}
assert.equal(longRun.remaining, 0);
assert.equal(
  Math.round(longRun.realized * 100) + Math.round(longRun.unrealized * 100),
  Math.round(longRun.profit * 100),
);
assert.deepEqual(longRun, practice(dataset, actions, 100000, 0.65, 5, 1));
console.log(
  "Paper desk verified",
  dataset.length,
  "bars,",
  actions.length,
  "decisions,",
  filled,
  "fills, 0 cash or position mismatches",
);

assert.equal(session([]).hold, 2000);
assert.equal(session([wait]).hold, 1999);
assert.equal(
  session([wait, wait], sample(), sample(110, 120, 109, 111)).hold,
  2208,
);
assert.equal(session([buy, sell]).drawdown.toFixed(4), "0.0010");
assert.equal(session([wait]).drawdown, 0);
assert.deepEqual(
  session([wait], sample(), unrevealed, unrevealed),
  session([wait]),
);
assert.equal(session([buy, wait]).hold, session([wait, wait]).hold);
assert.equal(session([wait], sample(), sample(), sample(), 100).hold, 1980);

// The guided gap scenario must settle at the open before intraday highs.
const drill = practice(
  [
    sample(),
    sample(),
    sample(),
    sample(100, 101, 99),
    sample(90, 108, 87, 102),
  ],
  [
    basic("Buy", { units: 10 }),
    basic("Wait", { protect: { stop: 98, target: 104 } }),
    wait,
  ],
  10000,
  1,
  0,
  1,
);
assert.equal(drill.realized, -102);
assert.equal(drill.equity, 9898);
assert.equal(drill.audit.at(-1).reason, "Stop at open");
assert.equal(drill.active, null);

// Replay callers may supply bars directly, bypassing the CSV reader.
for (const bad of [
  { open: NaN },
  { close: Infinity },
  { open: 0 },
  { low: undefined },
  { high: 95 },
  { low: -1 },
  { close: "100" },
]) {
  const broken = { ...sample(), ...bad };
  assert.throws(() => session([buy], broken), /Invalid revealed candle/);
  assert.deepEqual(session([buy], sample(), broken), session([buy]));
}
buildSync({
  entryPoints: ["lib/chart-study.ts"],
  platform: "node",
  bundle: true,
  outfile: "work/study.cjs",
});
const { ema20 } = req("../work/study.cjs");
const initialBars = Array.from({ length: 20 }, (_, i) => ({ close: i + 1 }));
const line20 = ema20([...initialBars, { close: 21 }]);
assert.deepEqual(line20.slice(0, 19), Array(19).fill(null));
assert.equal(line20[19], 10.5);
assert.equal(line20[20], 11.5);
assert.deepEqual(ema20(dataset).slice(0, 40), ema20(dataset.slice(0, 40)));
assert.equal(ema20(Array(50).fill({ close: 8 })).at(-1), 8);
console.log(
  "Revealed price checks and EMA warmup, weighting and prefix invariance passed",
);

// Compare integer arithmetic with the public replay path, including half cents.
for (let tick = 1; tick <= 30000; tick++) {
  const p = tick / 100;
  const expected = Math.floor((tick * 10005 + 5000) / 10000) / 100;
  const result = session([buy], sample(p, p, p, p), sample(), sample(), 5);
  assert.equal(result.audit[0].price, expected);
}
const ten = sample(10, 10, 10, 10);
assert.equal(outcome([buy], ten, ten, ten, 5).price, 10.01);
assert.equal(outcome([buy, sell], ten, ten, ten, 5).price, 10);
assert.equal(outcome([buy], ten, ten, ten, 4.999).price, 10);
assert.equal(outcome([buy], ten, ten, ten, 5.001).price, 10.01);
assert.equal(outcome([buy], sample(1.005, 2, 1, 1)).price, 1.01);
assert.equal(practice(limited, [buy], 1000, 1.005, 0, 1).fees, 1.01);
console.log(
  "30,000 buy prices and fractional price, fee and slippage boundaries passed",
);

// Every whole-dollar opening and enclosing daily range in [$95, $105].
// Test both contract sizes with enough cash for a second purchase.
{
  const base = {
    open: 100,
    close: 100,
    high: 100,
    low: 100,
    day: "2025-01-01",
  };
  const ticket = (side, extra = {}) => ({
    side,
    note: "",
    units: 10,
    ...extra,
  });
  const enter = ticket("Buy");
  let tests = 0,
    filled = 0,
    expired = 0,
    both = 0;
  for (let open = 95; open <= 105; ++open)
    for (let low = 95; low <= open; ++low)
      for (let high = open; high <= 105; ++high)
        for (const close of new Set([low, open, high]))
          for (const multiplier of [1, 100]) {
            const bar = { open, high, low, close, day: "2025-01-04" };
            const data = [
              base,
              { ...base, day: "2025-01-02" },
              { ...base, day: "2025-01-03" },
              bar,
            ];
            const starting = 250000;
            const checks = [
              [ticket("Buy"), open],
              [ticket("Sell"), open],
              [
                ticket("Buy", { kind: "Limit", trigger: 98 }),
                low <= 98 ? Math.min(98, open) : null,
              ],
              [
                ticket("Buy", { kind: "Stop", trigger: 104 }),
                high >= 104 ? Math.max(104, open) : null,
              ],
              [
                ticket("Sell", { kind: "Limit", trigger: 104 }),
                high >= 104 ? Math.max(104, open) : null,
              ],
              [
                ticket("Sell", { kind: "Stop", trigger: 98 }),
                low <= 98 ? Math.min(98, open) : null,
              ],
              [
                ticket("Wait", { protect: { stop: 98, target: 104 } }),
                open >= 104 || open <= 98
                  ? open
                  : low <= 98
                    ? 98
                    : high >= 104
                      ? 104
                      : null,
              ],
            ];
            for (const [order, price] of checks) {
              const x = practice(
                data,
                [enter, order],
                starting,
                1,
                0,
                multiplier,
              );
              const last = x.audit.at(-1);
              const signed =
                price === null ? 0 : order.side === "Buy" ? 10 : -10;
              const cash =
                starting -
                100 * 10 * multiplier -
                1 -
                (price === null ? 0 : price * signed * multiplier + 1);
              assert.equal(last.price, price);
              assert.equal(x.units, 10 + signed);
              assert.equal(x.cash, cash);
              assert.equal(x.equity, cash + (10 + signed) * close * multiplier);
              assert.equal(x.profit, x.realized + x.unrealized);
              if (price === null) expired++;
              else filled++;
              if (
                order.protect &&
                open > 98 &&
                open < 104 &&
                low <= 98 &&
                high >= 104
              ) {
                assert.equal(last.reason, "Both touched · stop first");
                both++;
              }
              tests++;
            }
          }
  assert.deepEqual([tests, filled, expired, both], [10164, 7610, 2554, 240]);
  console.log(
    "10,164 synthetic order scenarios passed, including 240 ambiguous exits",
  );
}

// Exercise paper fills independently of any live data.
{
  const data = Array.from({ length: 7 }, (_, i) => ({
    day: String(i),
    open: 100,
    close: 100,
    low: 95,
    high: 105,
  }));
  const trade = (side, extra = {}) => ({ side, units: 10, note: "", ...extra });
  const sim = (orders, capacity = 4, halt = 0, halfSpread = 0) =>
    practice(data, orders, 10000, 1, 0, 1, { capacity, halt, halfSpread });
  const b = trade("Buy"),
    s = trade("Sell"),
    w = trade("Wait", { protect: { stop: 98, target: 104 } });
  assert.equal(sim([b]).units, 4);
  assert.equal(sim([b]).cash, 9599);
  assert.equal(sim([b, s]).audit[1].status, "Insufficient units");
  assert.equal(sim([b], 4, 1).cash, 10000);
  assert.equal(sim([b], 4, 0, 10).cash, 9598.6);
  assert.equal(sim([b, b, w]).active.stop, 98);
  assert.equal(sim([b, b, w, trade("Wait")]).units, 0);
  assert.equal(sim([b, b, w, trade("Wait")]).realized, -20);
  assert.equal(sim([b, b, w], 4, 3).units, 8);
  assert.equal(sim([b, b, w], 4, 3).active.target, 104);
  assert.throws(() => sim([b], -1));
  let checked = 0;
  for (let cap = 1; cap <= 20; cap++)
    for (let halt = 0; halt <= 2; halt++)
      for (let spread = 0; spread <= 50; spread++) {
        const qty = Math.min(cap, 10);
        const x = sim([b, trade("Sell", { units: qty })], cap, halt, spread);
        const bought = halt !== 1;
        const sold = bought && halt !== 2;
        const cash =
          1000000 -
          (bought ? qty * (10000 + spread) + 100 : 0) +
          (sold ? qty * (10000 - spread) - 100 : 0);
        assert.equal(x.cash, cash / 100);
        assert.equal(x.units, bought && !sold ? qty : 0);
        assert.equal(
          Math.round(x.profit * 100),
          Math.round((x.realized + x.unrealized) * 100),
        );
        checked++;
      }
  console.log("Market conditions:", checked, "round trips checked");
}

// A single-close preview is independent of the slow history/options query.
const lookups = [];
try {
  global.fetch = async (url) => {
    const sql = new URL(url).searchParams.get("q");
    lookups.push(sql);
    const date = sql?.match(/date='([0-9-]+)'/)?.[1];
    if (date) {
      return Response.json({
        rows: [{ act_symbol: "XTEST", date, open: 11, close: 12 }],
      });
    }
    if (sql?.includes("date IN")) {
      return Response.json({
        rows: ["2024-02-01", "2024-02-02"].map((date, i) => ({
          act_symbol: "XTEST",
          date,
          open: 10,
          close: 10 + i,
        })),
      });
    }
    return Response.json({ rows: [] });
  };
  const base = "https://example.org/api/market?symbol=XTEST";
  const peek = await (await market(new URL(base + "&part=stock"), {})).json();
  assert.equal(peek.price, 12);
  assert.equal(lookups.length, 1);
  assert.match(lookups[0], /LIMIT 1$/);
  const historyResult = await (await market(new URL(base), {})).json();
  assert.equal(historyResult.stock.length, 2);
  assert.equal(historyResult.price, 11);
  assert.ok(lookups.some((sql) => sql?.includes("date IN")));
  assert.equal(
    (await market(new URL(base.replace("XTEST", "ZZZZZ") + "&part=stock"), {}))
      .status,
    503,
  );
  console.log(
    "Checked isolated archive preview, full history and wrong-symbol rejection.",
  );
} finally {
  global.fetch = direct;
}

import { sampleSeries } from "../public/terminal/strategy.mjs";
{
  const { labStudy, replay } = req("../work/check/market.cjs");
  const prices = fixture();
  assert.deepEqual(
    sampleSeries(),
    prices.map(({ day, close }) => ({ d: day, p: close })),
  );
  const params = { fast: 12, slow: 36, capital: 10000, fee: 1, bps: 5 };
  for (const name of ["Trend", "Momentum", "Reversal"]) {
    const result = labStudy(prices, name, params);
    assert.equal(result.scenarios.length, 4);
    const [base, stress, early, late] = result.scenarios;
    assert.equal(base.bps, 5);
    assert.equal(stress.bps, 15);
    const cut = Math.floor(prices.length * 0.7);
    assert.equal(early.end, prices[cut - 1].day);
    assert.equal(late.start, prices[cut].day);
    assert.equal(
      late.change,
      replay(
        prices.slice(cut - 36),
        name,
        name === "Trend" ? 12 : 1,
        36,
        10000,
        1,
        5,
      ).profit / 10000,
    );
    assert.equal(
      labStudy(prices.slice(0, 45), name, { ...params, bps: 1000 }).scenarios
        .length,
      1,
    );
    assert.equal(
      labStudy(
        prices.map((r) => ({ ...r, open: 100.1, close: 100.1 })),
        name,
        params,
      ).a.trades.length,
      0,
    );
  }
  for (const extra of [
    { fee: Infinity },
    { capital: Infinity },
    { fee: 1001 },
    { bps: -1 },
  ])
    assert.throws(() => labStudy(prices, "Trend", { ...params, ...extra }));
  console.log(
    "Verified whole-share cost sensitivity, split alignment and shared sample history",
  );
}
