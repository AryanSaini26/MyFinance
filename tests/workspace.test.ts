import { practice } from "../apps/web/src/lib/market";
import { it, expect } from "vitest";
import {
  alternatives,
  cashCalendar,
  minimumSalary,
  ontario,
  simulate,
  recovery,
} from "../apps/web/src/lib/planning";
import {
  bars,
  holdings,
  payoff,
  replay,
  fixture,
} from "../apps/web/src/lib/market";
import { readObservations, readPress } from "../apps/web/src/lib/routes/rates";
it("finds a one-time ceiling without rounding past the available budget", () => {
  const p = {
    currency: "CAD" as const,
    start: "2027-01",
    target: "1200",
    invested: "0",
    takeHome: "410",
    expenses: "300",
    years: 1,
    cost: "40",
    costMonth: 6,
    includeGoals: true,
    returnBps: 0,
    inflationBps: 0,
  };
  expect(alternatives(p, [])).toEqual({
    earliest: "2027-12",
    maximum: "120.00",
  });
  expect(alternatives({ ...p, takeHome: "399" }, [])).toEqual({
    earliest: "2028-12",
    maximum: null,
  });
});
it("finds rent-before-pay shortfalls, protects one shared buffer and excludes day 91", () => {
  const c = cashCalendar(
    "2027-01-01",
    "500",
    "100",
    "2027-01-01,Pay,1000,0\n2027-01-01,Rent,-700,0\n2027-04-01,Out,-10000,0",
  );
  expect(c.first).toBe("2027-01-01");
  expect(c.minimum).toBe("-200.00");
  expect(c.free).toBe("-300.00");
  expect(c.closing).toBe("800.00");
  expect(
    cashCalendar("2027-01-01", "0", "0", "2026-12-25,Food,-10,7").path,
  ).toHaveLength(13);
});
it("caps 2026 employee premiums and checks inverse salary near bracket boundaries", () => {
  expect(ontario(0).net).toBe(0);
  expect(ontario(100000)).toMatchObject({
    cpp: 4646.45,
    cpp2: 416,
    ei: 1123.07,
    health: 750,
  });
  expect(ontario(85000, 5000).net).toBeGreaterThan(ontario(85000).net);
  for (const cut of [
    3500, 20000, 36000, 48000, 53891, 58523, 68900, 72000, 74600, 85000, 107785,
    117045, 150000, 181440, 200000, 220000, 258482,
  ]) {
    for (const n of [cut - 1, cut, cut + 1])
      expect(minimumSalary(ontario(n).net)).toBe(n);
  }
});
it("replays identical path IDs across partitions and detects a cash deficit", () => {
  const p = {
    start: 300,
    monthly: 10,
    due: [0, 20, 0, 0],
    annual: 0.05,
    sigma: 0.16,
    crash: 0,
    at: 1,
    gap: 0,
    rent: 0,
    seed: 123,
    extra: 0,
  };
  const all = simulate(p, 0, 25);
  expect([...simulate(p, 0, 12).paths, ...simulate(p, 12, 13).paths]).toEqual(
    all.paths,
  );
  expect(all.paths.every(([x, y]) => x === y)).toBe(true);
  expect(simulate({ ...p, gap: 1 }, 0, 1).stressReserve).toBe(10);
  expect(simulate({ ...p, sigma: 0, annual: 0 }, 0, 1).paths[0]).toEqual([
    320, 320,
  ]);
});
it("charges fees and uses only the previous close to trade", () => {
  const b = bars(
    "date,open,close\n2026-01-01,9,9\n2026-01-02,9,10\n2026-01-03,20,1\n2026-01-04,5,5",
  );
  const a = replay(b, "Trend", 1, 2, 100, 1, 0);
  expect(a.trades[0]).toEqual({
    signal: "2026-01-02",
    day: "2026-01-03",
    side: "Buy",
    price: 20,
    qty: 4,
    cash: 19,
  });
  expect(a.profit).toBe(-62);
  expect(a.costs).toBe(2);
  expect(
    replay(fixture(), "Reversal", 2, 10, 200, 3, 5).trades.every(
      (t) => t.cash >= 0,
    ),
  ).toBe(true);
  expect(() =>
    bars("2026-02-30,2,2\n2026-01-01,1,1\n2026-01-02,2,2"),
  ).toThrow();
  expect(payoff(true, true, 100, 4, 112, 1, 1)).toBe(799);
  expect(payoff(false, false, 100, 4, 0, 2, 5)).toBe(-19205);
});
it("allocates residual book cost after a split, rejects oversells and requires reconciliation", () => {
  const rows =
    "2026-01-01,X,BUY,3,50,3\n2026-01-10,X,SPLIT,2,0\n2026-01-11,X,SELL,2,35,1";
  expect(holdings(rows + "\n2026-01-12,X,MARK,4,40")[0]).toMatchObject({
    basis: "102.00",
    value: "160.00",
    realized: "18.00",
    gain: "58.00",
  });
  expect(() => holdings(rows)).toThrow();
  expect(() => holdings(rows.replace("SELL,2", "SELL,7"))).toThrow();
  expect(() => holdings(rows + "\n2026-01-12,X,MARK,2,40")).toThrow();
});
it("rejects malformed feeds and untrusted news links", () => {
  const f = {
    observations: [
      { d: "2026-01-01", FXUSDCAD: { v: "1.4" }, V39079: { v: "2.5" } },
    ],
  };
  expect(readObservations(f)[0].observations[0].value).toBe(2.5);
  expect(() => readObservations({ observations: [] })).toThrow();
  const item =
    "<item><title>Report</title><link>https://www.bankofcanada.ca/2026/report/</link><pubDate>Fri, 02 Jan 2026 13:00:00 GMT</pubDate></item>";
  expect(readPress(item)).toHaveLength(1);
  expect(
    readPress(item.replace("bankofcanada.ca", "example.org")),
  ).toHaveLength(0);
});
it("does not reveal a future fill, consumes rejected orders and marks contract units", () => {
  const data = bars("2026-01-01,2,2\n2026-01-02,3,4\n2026-01-03,6,5");
  const buy = { units: 1, side: "Buy" as const, note: "test" };
  expect(practice(data, [], 1000, 1, 0, 100).visible).toHaveLength(1);
  const rejected = practice(data, [buy], 100, 1, 0, 100);
  expect(rejected.remaining).toBe(1);
  expect(rejected.units).toBe(0);
  expect(rejected.audit[0].status).toBe("Insufficient cash");
  const close = practice(
    data,
    [buy, { ...buy, side: "Sell" }],
    1000,
    1,
    0,
    100,
  );
  expect(close.units).toBe(0);
  expect(close.profit).toBe(298);
});
it("finds the smallest whole-dollar recovery with a binding payment", () => {
  const p = {
    start: 0,
    monthly: 10,
    due: [30, 0, 0],
    annual: 0,
    sigma: 0.16,
    crash: 0,
    at: 1,
    gap: 0,
    rent: 1,
    seed: 2,
    extra: 0,
  };
  expect(recovery(p, 0)).toBe(21);
  expect(recovery(p, 90)).toBe(31);
});

it("loses all pay during a job gap, delays the bonus and shocks only exposed funds", () => {
  const p = {
    start: 1000,
    monthly: 100,
    lostIncome: 500,
    due: [0, 0],
    annual: 0,
    sigma: 0,
    at: 0,
    crash: 0.2,
    fxLoss: 0.1,
    bonus: 500,
    bonusMonth: 0,
    delay: 1,
    gap: 1,
    rent: 0,
    seed: 1,
    extra: 0,
  };
  expect(simulate(p, 0, 1).stressReserve).toBe(400);
  expect(simulate(p, 0, 1).paths[0][1]).toBeCloseTo(1320);
  expect(simulate({ ...p, delay: 2 }, 0, 1).paths[0][1]).toBeCloseTo(820);
});
