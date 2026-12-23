import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/review"; export * from "./lib/planning";export * from "./lib/statement"',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  outfile: "work/review.cjs",
});
const {
  deductionBenefit,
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
