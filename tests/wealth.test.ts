import { it, expect } from "vitest";
import { solveWealth, type WealthInput } from "../apps/web/src/lib/wealth-plan";
import { cents, decimal } from "../apps/web/src/lib/goal-plan";
const base: WealthInput = {
  currency: "CAD",
  start: "2027-01",
  years: 1,
  target: "1200",
  invested: "0",
  takeHome: "400",
  expenses: "300",
  cost: "0",
  costMonth: 1,
  returnBps: 0,
  inflationBps: 0,
  includeGoals: true,
};
const trip = {
  id: "1",
  name: "Trip",
  target: "800",
  saved: "200",
  due_month: "2027-02",
};
it("reconciles an exact zero-growth solution", () => {
  expect(solveWealth(base, [])).toMatchObject({
    takeHome: "400.00",
    annual: "4800.00",
    gap: "0.00",
    final: "1200.00",
    current: ["0.00", "1200.00"],
  });
});
it("meets every prefix even when the final target is easy", () => {
  const r = solveWealth(base, [trip]);
  expect(r).toMatchObject({
    required: "300.00",
    floor: "300.00",
    binding: "2027-02",
    projected: null,
    firstMiss: "2027-02",
    final: "3000.00",
  });
  expect(solveWealth({ ...base, includeGoals: false }, [trip]).required).toBe(
    "100.00",
  );
});
it("protects simultaneous costs and skips commitments past the horizon", () => {
  const r = solveWealth({ ...base, cost: "250", costMonth: 2 }, [
    trip,
    { ...trip, due_month: "2028-01" },
  ]);
  expect(r).toMatchObject({ later: 1, totalDue: "850.00", floor: "425.00" });
  expect(solveWealth(base, [{ ...trip, due_month: "2026-12" }]).overdue).toBe(
    1,
  );
});
it("inflates only the target and handles deficits or an already funded portfolio", () => {
  expect(solveWealth({ ...base, inflationBps: 500 }, []).required).toBe(
    "105.00",
  );
  expect(
    solveWealth({ ...base, invested: "1200", takeHome: "295" }, []),
  ).toMatchObject({ required: "0.00", firstMiss: "2027-01", projected: null });
});
it("reproduces the 25-year target and checks a cent below the threshold", () => {
  const p = {
    ...base,
    years: 25,
    returnBps: 500,
    target: "5000000",
    invested: "25000",
    expenses: "3750",
    takeHome: "12141.75",
  };
  const r = solveWealth(p, []);
  expect(r.takeHome).toBe("12141.76");
  expect(cents(r.projected!) < cents(r.target)).toBe(true);
  expect(cents(r.final) >= cents(r.target)).toBe(true);
});
it("rejects unsafe inputs", () => {
  for (const bad of [
    { target: "0" },
    { start: "9999-01" },
    { years: 51 },
    { costMonth: 13 },
    { returnBps: 9999 },
    { invested: "1.001" },
    { currency: "EUR" },
    { expenses: "-1" },
  ])
    expect(() => solveWealth({ ...base, ...bad } as WealthInput, [])).toThrow();
});
it("matches independent exhaustive zero-return schedules in cents", () => {
  for (let i = 1; i <= 100; i++) {
    const need = ((i * 7) % 93) + 1,
      cost = (i * 47) % 104,
      month = 1 + (i % 12);
    let best = 0;
    while (best * month < cost || best * 12 - cost < need) best++;
    const r = solveWealth(
      {
        ...base,
        target: decimal(BigInt(need)),
        cost: decimal(BigInt(cost)),
        costMonth: month,
      },
      [],
    );
    expect(cents(r.required)).toBe(BigInt(best));
  }
});
it("the returned budget works and one cent less fails under losses and gains", () => {
  for (const bps of [-1000, -250, 50, 650, 1500]) {
    const p = {
      ...base,
      years: 7,
      target: "100000",
      cost: "430.20",
      costMonth: 12,
      returnBps: bps,
    };
    const r = solveWealth(p, [trip]);
    const less = solveWealth(
      { ...p, takeHome: decimal(cents(r.takeHome) - 1n) },
      [trip],
    );
    expect(cents(r.final) >= cents(r.target)).toBe(true);
    expect(
      less.projected === null || cents(less.projected) < cents(r.target),
    ).toBe(true);
  }
});
