const esbuild = require("esbuild"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  vm = require("vm");
process.chdir(__dirname);
esbuild.buildSync({
  absWorkingDir: __dirname,
  stdin: {
    contents: `export * from "../apps/web/src/lib/statement";export * from "../apps/web/src/lib/timeline";export * from "../apps/web/src/lib/planning";export * from "../apps/web/src/lib/wealth-plan";export * from "../apps/web/src/lib/market";export * from "../apps/web/src/lib/revisions";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  outfile: "tools.cjs",
});
const {
  recovery,
  simulate,
  practice,
  alternatives,
  solveWealth,
  fixture,
  replay,
  savePlan,
  snapshot,
} = require("./tools.cjs");
const html = fs.readFileSync("MyFinance_Workspace.html", "utf8");
assert(!html.includes("<script src="));
new vm.Script(
  html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>")),
);
assert(html.includes("Paper desk"));
let seed = 1109;
const rnd = (n) => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return Math.floor((seed * n) / 2 ** 32);
};
let checked = 0;
for (let i = 0; i < 120; i++) {
  const p = {
    currency: "CAD",
    start: "2027-01",
    years: 1 + rnd(10),
    target: String(1 + rnd(50000)),
    takeHome: String(2000 + rnd(4000)),
    expenses: "1950",
    costMonth: 1 + rnd(12),
    cost: "0",
    invested: String(rnd(20000)),
    includeGoals: true,
    returnBps: rnd(1901) - 700,
    inflationBps: rnd(800),
  };
  const goals = [
    {
      id: "0",
      target: String(1 + rnd(7000)),
      saved: "0",
      due_month: "2027-09",
      name: "test",
    },
  ];
  const a = alternatives(p, goals);
  const test = (c) =>
    +solveWealth({ ...p, cost: c.toFixed(2) }, goals).gap <= 0;
  if (a.maximum === null) assert(!test(0));
  else {
    assert(test(+a.maximum));
    assert(!test(+a.maximum + 0.01));
  }
  const z = savePlan.parse({
    request: crypto.randomUUID(),
    schema: 1,
    parent: i,
    plan: p,
    goals,
    name: "Trial",
  });
  assert.deepEqual(snapshot(z).result, solveWealth(p, goals));
  checked++;
}
const data = fixture();
for (let i = 1; i < 120; i++) {
  const m = ["Trend", "Reversal", "Momentum"][rnd(3)];
  const full = replay(data, m, 4, 15, 5000, 1, 5);
  const cut = 16 + rnd(320);
  const early = replay(data.slice(0, cut), m, 4, 15, 5000, 1, 5);
  assert.deepEqual(early.values, full.values.slice(0, cut));
}
const p = {
  start: 25000,
  monthly: 3000,
  due: Array.from({ length: 360 }, (_, i) => (i % 40 === 20 ? 10000 : 0)),
  annual: 0.05,
  sigma: 0.18,
  crash: 0.38,
  at: 258,
  gap: 3,
  rent: 100,
  seed: 23,
  extra: 250,
};
let t = performance.now(),
  whole = simulate(p, 0, 2000);
console.log({ checked, serialMs: performance.now() - t });
const chunks = Array.from(
  { length: 20 },
  (_, i) => simulate(p, i * 100, 100).paths,
).flat();
assert.deepEqual(chunks, whole.paths);
console.log("paired simulation partitions match, 119 strategy prefixes passed");
const {
  holdings,
  bars,
  statement,
  sampleStatement,
  recurring,
  example,
  timeline,
  allocations,
  ontario,
  minimumSalary,
} = require("./tools.cjs");
const report = statement(sampleStatement, "Market,Groceries", "Groceries,550");
assert.equal(
  fs.readFileSync("examples/statement.csv", "utf8").trim(),
  sampleStatement.trim(),
);
assert.deepEqual(
  report.observations.map((x) => x.expenses),
  ["2358.00", "2440.00", "2569.00"],
);
assert.equal(report.excluded, 7);
assert.equal(report.budgets[0].carry, "65.00");
assert.equal(recurring(report.rows, "2027-01-01").length, 2);
assert.deepEqual(holdings(fs.readFileSync("examples/ledger.csv", "utf8")), [
  {
    symbol: "NORTH",
    units: "4",
    basis: "102.00",
    value: "160.00",
    gain: "58.00",
    realized: "18.00",
    income: "0.00",
  },
]);
const demo = practice(
  bars(fs.readFileSync("examples/premiums.csv", "utf8")),
  ["Buy", "Sell"].map((side) => ({ side, units: 1, note: "demo" })),
  1000,
  0,
  0,
  100,
);
assert.equal(demo.profit, 300);
const plan = example("2027-01");
assert.equal(timeline(plan).needed, "900.00");
plan.funding = [
  { source: 1, id: "trip", priority: 3 },
  { source: 1, id: "house", priority: 1 },
];
assert.deepEqual(
  allocations(
    plan,
    ["trip", "house"].map((id) => ({
      id,
      name: id,
      due_month: "2027-09",
      target: "2000",
      saved: "0",
    })),
  ).map((x) => [x.goal.id, x.reserved]),
  [
    ["house", "2000.00"],
    ["trip", "500.00"],
  ],
);
const tax = ontario(1300 * 52, 80 * 52);
assert.equal((tax.federal + tax.provincial - 9222.11).toFixed(2), "0.54");
let checkedIncome = 0;
for (const b of [
  3500, 20000, 25000, 36000, 38500, 48000, 48600, 53891, 58523, 68900, 72000,
  72600, 74600, 85000, 107785, 117045, 150000, 181440, 200000, 200600, 220000,
  258482,
]) {
  for (const adjustment of [-1, 0, 1]) {
    const gross = b + adjustment,
      net = ontario(gross).net;
    const floor = minimumSalary(net);
    assert(ontario(floor).net >= net && ontario(floor - 1).net < net);
    checkedIncome++;
  }
}
console.log(
  "Verified example files, protected balances, cash gap, CRA example residual and",
  checkedIncome,
  "salary inversions",
);
