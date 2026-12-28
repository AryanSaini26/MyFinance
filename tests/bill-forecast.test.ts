import { it, expect } from "vitest";
import {
  projectBills,
  type Projection,
} from "../apps/web/src/lib/bill-forecast";
const p: Projection = {
  start: "2024-02-28",
  days: 30,
  posted: [
    { day: "2024-02-28", net: "-6000", count: 1 },
    { day: "2024-02-29", net: "2000", count: 1 },
  ],
};
const b = {
  revision: 1,
  occurrence: "a",
  day: "2024-02-27",
  unpaid: "10000",
  changed: false,
};
it("corrects only the reserve for partial payments, refunds, reversals and corrections", () => {
  const run = (unpaid: string) => projectBills(p, [b], "150", { ...b, unpaid });
  expect(run("10000")).toMatchObject({
    low: "-10.00",
    lowDay: p.start,
    shortfall: p.start,
    close: "10.00",
  });
  expect(run("4000")).toMatchObject({
    low: "50.00",
    shortfall: "",
    cash: "110.00",
    close: "70.00",
  });
  expect(run("6000")?.close).toBe("50.00");
  expect(run("0")?.close).toBe("110.00");
  expect(projectBills(p, [b], "150")?.close).toBe("10.00");
  expect(projectBills(p, [{ ...b, changed: true }], "150")).toBeNull();
  expect(projectBills(p, [b], "1.001")).toBeNull();
});
it("uses a half-open horizon and sums same-day obligations without floating point", () => {
  const bills = [
    b,
    { ...b, occurrence: "b", unpaid: "1" },
    { ...b, occurrence: "c", day: "2024-03-29" },
  ];
  const run = projectBills(p, bills, "150", {
    ...b,
    occurrence: "d",
    day: "2024-03-28",
    unpaid: "2",
  });
  expect(run?.activity.at(-1)).toEqual({
    day: "2024-03-28",
    due: "0.02",
    net: "0.00",
    available: "9.97",
  });
  expect(projectBills({ ...p, days: 365 }, bills, "150")?.close).toBe("-90.01");
  expect(
    projectBills(
      {
        ...p,
        days: 90,
        posted: [{ day: p.start, net: "9007199254740997", count: 55 }],
      },
      [],
      "-0.01",
    )?.cash,
  ).toBe("90071992547409.96");
});
