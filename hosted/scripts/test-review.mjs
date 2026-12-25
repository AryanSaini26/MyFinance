import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const output = fileURLToPath(new URL("../work/review.cjs", import.meta.url));
mkdirSync(new URL("../work/", import.meta.url), { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/investment-tax";export * from "./lib/review"; export * from "./lib/planning";export * from "./lib/statement"; export * from "./lib/activity";export * from "./lib/wealth-plan"',
    resolveDir: root,
  },
  bundle: true,
  platform: "node",
  outfile: output,
});
const {
  deductionBenefit,
  spendingPace,
  solveWealth,
  review,
  room,
  caps,
  statement,
  sampleStatement,
  intent,
  classify,
} = createRequire(import.meta.url)("../work/review.cjs");
assert.equal(deductionBenefit(80000, 1000), 296.5);
assert.equal(deductionBenefit(0, 0), 0);
assert.throws(() => deductionBenefit(100, 101));
assert.deepEqual(room("7000", "5000", "2500"), {
  left: 200000n,
  after: -50000n,
});
assert.equal(room("8000", "2500", "1000", "4500").after, 0n);
assert.throws(() => room("1000", "-1", "40"));
assert.throws(() => room("", "0", "0"));
const line = caps([
  { category: "Food, weekly", value: "200" },
  { category: "Dining", value: "10.01" },
]);
assert.equal(
  statement(sampleStatement, "", line).budgets[0].category,
  "Food, weekly",
);
assert.throws(() =>
  caps([
    { category: "a", value: "5" },
    { category: "a", value: "2" },
  ]),
);
const p = {
  currency: "CAD",
  start: "2027-01",
  takeHome: "2800",
  expenses: "1900",
  target: "100",
  years: 2,
  invested: "1000",
  cost: "200",
  costMonth: 1,
  returnBps: 0,
  inflationBps: 0,
  includeGoals: false,
};
const goals = [
  { id: "b", name: "Bike", saved: "100", target: "700", due_month: "2027-02" },
  { id: "a", name: "Books", saved: "0", target: "200", due_month: "2027-01" },
];
const r = review(p, goals, "1200", "100");
assert.equal(r.need, 50000n);
assert.equal(r.margin, 40000n);
assert.equal(r.targets[0].id, "a");
assert.equal(r.targets[1].allocation, 10000n);
assert.equal(review(p, [], "0.01", "0").reserve, 1n);
assert.throws(() => review(p, goals, "0", "2000"));
assert.equal(intent("can i afford $200?"), "purchase");
assert.equal(
  await classify("hi", { prompt: async () => '{"topic":"Execute an order"}' }),
  "other",
);
assert.equal(
  await classify("?", { prompt: async () => '{"topic":"goals"}' }),
  "goals",
);
console.log(
  "Budget, room, Ontario savings, priority, CSV and constrained routing passed.",
);

assert.equal(intent("Where did I overspend?"), "spending");
const { pool, dividends } = createRequire(import.meta.url)(
  "../work/review.cjs",
);
const event = (action, units, gross, fee = "0", fx = "1") => ({
  action,
  units,
  gross,
  fee,
  fx,
});
const acb = pool([
  event("Buy", "100", "1000", "5", "1.30"),
  event("Sell", "40", "600", "3", "1.35"),
]);
assert.equal(acb.gains, 28335n);
assert.equal(acb.basis, 78390n);
assert.equal(acb.details[1].allocated, 52260n);
const a = event("Buy", "10", "100");
assert.equal(
  pool([a, event("Buy", "10", "200"), event("Sell", "5", "100")]).gains,
  2500n,
);
assert.equal(pool([a, event("Return of capital", "0", "120")]).gains, 2000n);
assert.equal(pool([a, event("Sell", "2", "1")]).included, null);
assert.equal(
  pool([a, event("Split", "20", "0"), event("Sell", "15", "80")]).basis,
  2500n,
);
assert.throws(() => pool([a, event("Sell", "11", "11")]));
assert.throws(() => pool([event("Buy", "-1", "11")]));
assert.deepEqual(dividends("100", "100", "100", "15", "1.35"), {
  taxable: 25300n,
  federal: 3111n,
  ontario: 1723n,
  gross: 13500n,
  tax: 2025n,
  net: 11475n,
});
assert.throws(() => dividends("0", "0", "100", "101", "1.35"));
for (let n = 1; n <= 1000; n++) {
  const rows = pool([
    event("Buy", "3", String(n)),
    event("Sell", "1", "1"),
    event("Sell", "2", "1"),
  ]);
  assert.equal(rows.basis, 0n);
  assert.equal(
    rows.details[1].allocated + rows.details[2].allocated,
    BigInt(n) * 100n,
  );
}
console.log(
  "Ontario investment tax, FX, dividend and loss examples passed with 1,000 partial sale cost conservation checks.",
);

{
  const { balances, purchaseIndex, budgetFor, template } = createRequire(
    import.meta.url,
  )("../work/review.cjs");
  const limits = "Housing,1800\nGroceries,550\nDining,75\nSubscriptions,20";
  const r = statement(sampleStatement, "", limits);
  const m = balances(r.budgets, true);
  assert.deepEqual(
    [m.limits, m.carry, m.spent, m.over, m.remaining, m.net],
    [244500n, 9200n, 256900n, 3800n, 600n, -3200n],
  );
  assert.equal(balances(r.budgets, false).net, -12400n);
  assert.equal(purchaseIndex(r).pending, 12000n);
  const other = statement(
    template +
      "\na,2026-02-01,X,Cafe,-90,Food:20|Home:50|Food:20,posted\nb,2026-02-02,X,Savings,-60,Transfer,posted\nc,2026-02-03,X,Store,-2.95,Food,pending\nd,2026-02-04,X,Payroll,10,Income,posted",
    "",
    "Food,0",
  );
  const idx = purchaseIndex(other);
  assert.equal(idx.pending, 295n);
  assert.equal(idx.groups.get("Food")[0].amount, 4000n);
  assert.equal(idx.groups.size, 2);
  assert.equal(balances(other.budgets, true).unassigned, 5000n);
  const move = balances(
    budgetFor(
      r.months,
      limits
        .replace("Dining,75", "Dining,80")
        .replace("Subscriptions,20", "Subscriptions,15"),
    ),
    true,
  );
  assert.equal(move.limits, m.limits);
  assert.equal(
    move.items.find((x) => x.category === "Subscriptions").left,
    -300n,
  );
  let seed = 258,
    cases = 0;
  const next = (lim) =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % lim;
  for (let i = 0; i < 1000; i++) {
    const months = Array.from({ length: 36 }, (_, k) => ({
      month: new Date(Date.UTC(2020, k, 1)).toISOString().slice(0, 7),
      spent: new Map(next(3) ? [["Food", BigInt(next(23000))]] : []),
    })).filter((_, k) => k === 35 || next(8));
    let carry = 0n;
    for (let j = 0; j < months.length - 1; j++) {
      const end = carry + 10000n - (months[j].spent.get("Food") ?? 0n);
      const days =
        (Date.parse(months[j + 1].month + "-01") -
          Date.parse(months[j].month + "-01")) /
        86400000;
      carry = days <= 31 && end > 0n ? end : 0n;
    }
    assert.equal(balances(budgetFor(months, "Food,100"), true).carry, carry);
    cases++;
  }
  console.log(
    "Budget balances, split charges, pending exclusions, draft transfer and",
    cases,
    "carry histories passed",
  );
}

{
  const sheet = statement(sampleStatement, "", "");
  const december = spendingPace(sheet, "2026-12");
  assert.equal(december.now.totals.at(-1), 256900n);
  assert.equal(december.before.totals.at(-1), 244000n);
  assert.equal(december.now.income, 580000n);
  assert.equal(december.pending.length, 1);
  assert.equal(december.purchases.length, 4);
  assert.equal(december.now.totals[2], 0n);
  assert.equal(december.now.totals[3], 180000n);
  assert.equal(spendingPace(sheet, "2026-10").before.posted, 0);
  const test = statement(
    [
      sampleStatement.split("\n")[0],
      "1,2025-12-03,A,Food,-9.99,Food,posted",
      "2,2025-12-17,A,Food,-50,Food,posted",
      "3,2026-01-04,A,Cart,-24.25,Food:12.10|Rent:10|Food:2.15,posted",
      "4,2026-01-05,A,Move,-11,Transfer,posted",
      "5,2026-01-06,A,Pending,-100,Food,pending",
    ].join("\n"),
    "",
    "",
  );
  const jan = spendingPace(test, "2026-01", "Food");
  assert.equal(jan.prior, "2025-12");
  assert.equal(jan.now.totals.at(-1), 1425n);
  assert.equal(jan.before.totals.at(-1), 999n);
  assert.equal(jan.purchases.length, 1);
  const p = {
    currency: "CAD",
    start: "2026-01",
    years: 2,
    invested: "100",
    takeHome: "2500",
    expenses: "2000",
    cost: "800",
    costMonth: 2,
    returnBps: 0,
    inflationBps: 0,
    includeGoals: false,
    target: "10000",
  };
  const plan = solveWealth(p, []);
  assert.deepEqual(plan.currentDeposits, ["0.00", "5200.00", "11200.00"]);
  assert.equal(plan.projected, "11300.00");
  assert.equal(plan.requiredDeposits.length, plan.path.length);
  assert.deepEqual(
    solveWealth({ ...p, returnBps: -300 }, []).currentDeposits,
    plan.currentDeposits,
  );
  assert.deepEqual(
    solveWealth({ ...p, takeHome: "0" }, []).currentDeposits,
    [],
  );
  console.log(
    "Activity comparisons, split spending, partial periods and forecast attribution passed.",
  );
}
