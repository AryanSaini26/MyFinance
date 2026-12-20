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
        bars: [{ t: "2026-12-17T00:00:00Z", o: 100, c: 101, v: 6000 }],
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
