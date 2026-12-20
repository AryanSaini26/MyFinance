import { it, expect } from "vitest";
import {
  statement,
  sampleStatement,
  template,
} from "../apps/web/src/lib/statement";
import { recurring } from "../apps/web/src/lib/timeline";
import { ontario } from "../apps/web/src/lib/planning";
it("keeps posted flows separate from transfers, pending debits and duplicates", () => {
  const r = statement(
    sampleStatement + "\n" + sampleStatement.split("\n")[1],
    "",
    "Groceries,550",
  );
  expect(r.observations[2]).toEqual({
    month: "2026-12",
    income: "5800.00",
    expenses: "2569.00",
    count: 5,
  });
  expect(r.budgets[0]).toEqual({
    category: "Groceries",
    carry: "65.00",
    limit: "550.00",
    spent: "631.00",
  });
  expect(r.excluded).toBe(7);
  expect(r.skipped).toBe(1);
  expect(
    recurring(r.rows, "2027-01-01")
      .map((x) => x.name)
      .sort(),
  ).toEqual(["Apartment", "Streambox"]);
  expect(() =>
    statement(
      sampleStatement +
        "\n" +
        sampleStatement.split("\n")[1].replace("5800", "5850"),
      "",
      "",
    ),
  ).toThrow("Conflicting");
});
it("honours quoted names, first rule, explicit splits and missing months", () => {
  const s =
    template +
    '\n1,2026-01-01,Cash,"Tea, shop",-10,,posted\n2,2026-03-01,Cash,Tea,-10,Meals:8|Tax:2,posted';
  const r = statement(s, "Tea,Drinks\nshop,Ignore", "Meals,15");
  expect(r.rows[1].category_id).toBe("Drinks");
  expect(r.budgets[0].spent).toBe("8.00");
  expect(r.budgets[0].carry).toBe("0.00");
  expect(r.weeks[0].month).toBe("2025-12-29");
  expect(() => statement(s.replace("Tax:2", "Tax:1"), "", "")).toThrow("Split");
  expect(() => statement(s.replace("posted", "bad"), "", "")).toThrow("row");
});
it("reports the known residual against the CRA 2026 weekly $1300 Ontario example", () => {
  const t = ontario(1300 * 52, 80 * 52);
  expect(t.federal + t.provincial - 9222.11).toBeCloseTo(0.54, 2);
  expect(t.cpp - 73.35 * 52).toBeCloseTo(-0.25, 2);
});
