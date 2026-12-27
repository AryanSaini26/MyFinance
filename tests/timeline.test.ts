import { expect, it } from "vitest";
import {
  example,
  allocations,
  calendarDiff,
  timeline,
  payoffMonths,
  recurring,
  timing,
} from "../apps/web/src/lib/timeline";
import { savePlan, snapshot } from "../apps/web/src/lib/revisions";
it("reserves each dollar once, debits first and tracks settlement time", () => {
  const p = example("2027-01");
  p.accounts[0].balance = "1000";
  p.events = [
    {
      name: "Pay",
      amount: "1000",
      date: p.start,
      every: "Once",
      delay: 0,
      from: 0,
      to: null,
    },
    {
      name: "First",
      amount: "-500",
      date: p.start,
      every: "Once",
      delay: 2,
      from: 0,
      to: 1,
    },
    {
      name: "Second",
      amount: "-500",
      date: p.start,
      every: "Once",
      delay: 0,
      from: 0,
      to: null,
    },
  ];
  const r = timeline(p);
  expect(r.first).toBe(p.start);
  expect(r.needed).toBe("500.00");
  expect(r.daily[0].total).toBe("4500.00");
  expect(r.daily[2].total).toBe("5000.00");
  p.events[1].date = "2027-03-31";
  expect(timeline(p).inTransit).toBe("500.00");
  p.accounts[0].asOf = "2026-12-31";
  expect(() => timeline(p)).toThrow(/Confirm/);
});
it("clamps February then recovers the 31st and round trips the calendar", () => {
  const p = example("2028-01");
  p.events = [{ ...p.events[0], date: "2028-01-31" }];
  p.days = 365;
  expect(
    timeline(p)
      .logs.slice(0, 3)
      .map((x) => x.day),
  ).toEqual(["2028-01-31", "2028-02-29", "2028-03-31"]);
  const payload = savePlan.parse({
    request: crypto.randomUUID(),
    parent: 0,
    name: "Base",
    schema: 1,
    plan: {
      start: "2028-01",
      currency: "CAD",
      years: 1,
      invested: "1000",
      target: "1200",
      takeHome: "400",
      expenses: "100",
      cost: "0",
      costMonth: 1,
      includeGoals: true,
      returnBps: 0,
      inflationBps: 0,
    },
    calendar: p,
    goals: [],
  });
  const saved = JSON.parse(JSON.stringify(snapshot(payload)));
  expect(timeline(saved.payload.calendar)).toEqual(timeline(p));
  expect(payoffMonths(100, 0, 30)).toEqual({
    interest: 0,
    months: 4,
    path: [100, 70, 40, 10, 0],
  });
  expect(payoffMonths(1000, 12, 9)).toBeNull();
});
it("suggests only repeated posted debits and does not repeat the most recent charge", () => {
  const rows = ["2026-12-31", "2027-01-31", "2027-02-28"].map((date, i) => ({
    date,
    id: String(i),
    account_id: "a",
    description: "Phone",
    pending: false,
    amount: "-90",
    category_id: "utilities",
  }));
  expect(recurring(rows, "2027-03-01")[0].date).toBe("2027-03-31");
  expect(
    recurring(
      rows.map((x, i) => ({ ...x, pending: i === 1 })),
      "2027-03-01",
    ),
  ).toHaveLength(0);
  expect(
    recurring(
      rows.map((x, i) => ({ ...x, account_id: String(i) })),
      "2027-03-01",
    ),
  ).toHaveLength(0);
  const p = example("2027-01");
  p.accounts[0].buffer = "";
  expect(timing.safeParse(p).success).toBe(false);
});
it("orders competing goals without double-counting cash and preserves duplicate rows in comparisons", () => {
  const p = example("2027-01");
  p.events = [];
  p.accounts[0].balance = "1000";
  const goals = ["a", "b"].map((id) => ({
    id,
    name: id,
    saved: "0",
    target: "400",
    due_month: "2027-07",
  }));
  p.funding = [
    { id: "a", source: 0, priority: 2 },
    { id: "b", source: 0, priority: 1 },
  ];
  const rows = allocations(p, goals);
  expect(rows.map((x) => [x.goal.id, x.reserved, x.left])).toEqual([
    ["b", "400.00", "0.00"],
    ["a", "100.00", "300.00"],
  ]);
  const charge = example(p.start.slice(0, 7)).events[0];
  expect(
    calendarDiff(
      { ...p, events: [charge] },
      { ...p, events: [charge, charge] },
    ),
  ).toHaveLength(1);
  expect(
    timing.safeParse({
      ...p,
      accounts: p.accounts.slice(0, 1),
      funding: [{ id: "b", source: 1, priority: 1 }],
    }).success,
  ).toBe(false);
});

function debits(dates: string[], amounts = ["-80"]) {
  return dates.map((date, i) => ({
    id: date,
    date,
    account_id: "checking",
    description: "Phone",
    pending: false,
    amount: amounts[i] ?? amounts[0],
    category_id: "utilities",
  }));
}

it("skips an already posted month and preserves the monthly anchor through February", () => {
  for (const [dates, start, next] of [
    [["2027-01-15", "2027-02-15", "2027-03-14"], "2027-03-15", "2027-04-15"],
    [["2027-01-31", "2027-02-28", "2027-03-28"], "2027-03-29", "2027-04-30"],
    [["2027-11-30", "2027-12-31", "2028-01-31"], "2028-02-01", "2028-02-29"],
  ] as const) {
    expect(recurring(debits([...dates]), start)).toMatchObject([
      { every: "Monthly", date: next },
    ]);
  }
});

it("keeps weekly and biweekly charges on their exact intervals", () => {
  const next = (dates: string[]) => recurring(debits(dates), "2027-02-16");
  expect(next(["2027-02-01", "2027-02-08", "2027-02-15"])).toMatchObject([
    { every: "Weekly", date: "2027-02-22" },
  ]);
  expect(next(["2027-01-18", "2027-02-01", "2027-02-15"])).toMatchObject([
    { every: "Biweekly", date: "2027-03-01" },
  ]);
});

it("bounds variable debits at 20%, preserves evidence order and separates subscriptions", () => {
  const dates = ["2027-01-15", "2027-02-15", "2027-03-15"];
  const start = "2027-03-16";
  const bills = debits(dates, ["-80", "-88", "-96"]);
  const rows = [bills[1], bills[2], bills[0]];
  const original = structuredClone(rows);
  expect(recurring(rows, start)).toMatchObject([
    {
      amount: "-96",
      low: 80,
      high: 96,
      evidence: bills.map(({ date, amount }) => ({ date, amount })),
    },
  ]);
  expect(rows).toEqual(original);
  expect(recurring(debits(dates, ["-80", "-88", "-96.01"]), start)).toEqual([]);
  const other = debits(["2027-01-10", "2027-02-10", "2027-03-10"], ["-88"]);
  expect(
    recurring([...debits(dates), ...other], start)
      .map((x) => [x.date, x.amount])
      .sort(),
  ).toEqual([
    ["2027-04-10", "-88"],
    ["2027-04-15", "-80"],
  ]);
});
