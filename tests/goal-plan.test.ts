import { describe, expect, it } from "vitest";
import { cents, decimal, forecastGoals } from "../apps/web/src/lib/goal-plan";
const goal = (
  id: string,
  target: string,
  due_month: string,
  saved = "0.00",
) => ({ id, name: id, target, due_month, saved });
describe("exact-cent savings forecasts", () => {
  it("round trips decimal strings without floating-point rounding", () => {
    expect(decimal(cents("9999999999999999.99"))).toBe("9999999999999999.99");
    expect(decimal(cents("-0.01"))).toBe("-0.01");
    expect(cents("1.23")).toBe(123n);
    expect(() => cents("1.234")).toThrow();
  });
  it("does not allocate the same monthly surplus twice", () => {
    const result = forecastGoals(
      [goal("later", "10.00", "2027-03"), goal("earliest", "10.00", "2027-02")],
      "2027-01",
      "10.00",
      "2.00",
      3,
    );
    expect(result.goals.map((g) => g.completionMonth)).toEqual([
      "2027-02",
      "2027-03",
    ]);
    expect(result.timeline.map((m) => m.allocated)).toEqual([
      "8.00",
      "8.00",
      "4.00",
    ]);
    expect(result.timeline[2].unallocated).toBe("4.00");
  });
  it("reports exact shortfalls even if a late goal later becomes fully funded", () => {
    const r = forecastGoals(
      [goal("g", "10.00", "2027-01", "1.00")],
      "2027-01",
      "5.00",
      "0.00",
      2,
    );
    expect(r.goals[0]).toMatchObject({
      deadlineShortfall: "4.00",
      completionMonth: "2027-02",
      projected: "10.00",
    });
  });
  it("keeps savings unchanged in a monthly deficit", () => {
    const r = forecastGoals(
      [goal("g", "3.00", "2027-01", "1.00")],
      "2027-01",
      "1.00",
      "2.00",
      1,
    );
    expect(r).toMatchObject({
      monthlySurplus: "-1.00",
      timeline: [{ allocated: "0.00", unallocated: "0.00", shortfall: "1.00" }],
    });
    expect(r.goals[0].projected).toBe("1.00");
  });
  it("uses deterministic ID ordering for equal deadlines and handles December rollover", () => {
    const r = forecastGoals(
      [goal("b", "1.00", "2027-01"), goal("a", "1.00", "2027-01")],
      "2026-12",
      "1.00",
      "0.00",
      2,
    );
    expect(r.goals.map((g) => [g.id, g.completionMonth])).toEqual([
      ["a", "2026-12"],
      ["b", "2027-01"],
    ]);
  });
  it("distinguishes past due and beyond-horizon goals", () => {
    const r = forecastGoals(
      [goal("past", "5", "2026-12", "1"), goal("future", "5", "2027-04")],
      "2027-01",
      "1",
      "0",
      1,
    );
    expect(r.goals.map((g) => g.deadlineShortfall)).toEqual(["4.00", null]);
  });
  it("rejects invalid date, negative income, invalid state and invalid horizon", () => {
    expect(() => forecastGoals([], "2027-13", "1", "0", 1)).toThrow();
    expect(() => forecastGoals([], "2027-01", "-1", "0", 1)).toThrow();
    expect(() =>
      forecastGoals([goal("g", "1", "2027-01", "2")], "2027-01", "1", "0", 1),
    ).toThrow();
    expect(() => forecastGoals([], "9999-12", "1", "0", 2)).toThrow();
  });
  it("preserves allocation conservation across 256 seeded scenarios", () => {
    let seed = 1247;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % n;
    };
    for (let run = 0; run < 256; run++) {
      const goals = Array.from({ length: 1 + random(12) }, (_, i) => {
        const target = 1 + random(10000),
          saved = random(target + 1);
        return goal(
          String(i),
          decimal(BigInt(target)),
          "2027-" + String(1 + random(12)).padStart(2, "0"),
          decimal(BigInt(saved)),
        );
      });
      const income = random(20000),
        expenses = random(20000),
        pool = BigInt(Math.max(0, income - expenses));
      const result = forecastGoals(
        goals,
        "2027-01",
        decimal(BigInt(income)),
        decimal(BigInt(expenses)),
        12,
      );
      let sum = 0n;
      for (const row of result.timeline) {
        expect(cents(row.allocated) + cents(row.unallocated)).toBe(pool);
        expect(cents(row.allocated) >= 0n && cents(row.unallocated) >= 0n).toBe(
          true,
        );
        sum += cents(row.allocated);
      }
      expect(
        result.goals.reduce(
          (total, g) => total + cents(g.projected) - cents(g.saved),
          0n,
        ),
      ).toBe(sum);
      expect(
        result.goals.every((g) => cents(g.projected) <= cents(g.target)),
      ).toBe(true);
    }
  });
});
