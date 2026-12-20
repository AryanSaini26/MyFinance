import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import {
  cents,
  decimal,
  forecastGoals,
} from "../apps/web/src/lib/goal-plan.ts";

// Synthetic deterministic stress workload. Not a database or API benchmark.
const runs = Number(process.argv[2] ?? "1000");
if (!Number.isSafeInteger(runs) || runs < 1 || runs > 100000)
  throw new Error("Choose between 1 and 100000 scenarios");
let seed = 42;
const rand = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % n;
};
function makeScenario() {
  return Array.from({ length: 100 }, (_, i) => {
    const target = 1 + rand(1000000);
    const saved = rand(target + 1);
    return {
      id: String(i),
      name: "Synthetic goal " + i,
      target: decimal(BigInt(target)),
      saved: decimal(BigInt(saved)),
      due_month:
        String(2027 + rand(10)) + "-" + String(1 + rand(12)).padStart(2, "0"),
    };
  });
}
const times = [];
for (let i = -20; i < runs; i++) {
  const goals = makeScenario();
  const income = rand(1000000),
    expenses = rand(1000000);
  const pool = BigInt(Math.max(0, income - expenses));
  const t = performance.now();
  const result = forecastGoals(
    goals,
    "2027-01",
    decimal(BigInt(income)),
    decimal(BigInt(expenses)),
    120,
  );
  const elapsed = performance.now() - t;
  let allocated = 0n;
  for (const row of result.timeline) {
    assert.equal(cents(row.allocated) + cents(row.unallocated), pool);
    assert(cents(row.allocated) >= 0n && cents(row.unallocated) >= 0n);
    allocated += cents(row.allocated);
  }
  assert.equal(
    result.goals.reduce(
      (sum, g) => sum + cents(g.projected) - cents(g.saved),
      0n,
    ),
    allocated,
  );
  assert(result.goals.every((g) => cents(g.projected) <= cents(g.target)));
  if (i >= 0) times.push(elapsed);
}
times.sort((a, b) => a - b);
const percentile = (p) => times[Math.ceil(p * times.length) - 1];
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      seed: 42,
      warmup: 20,
      scenarios: runs,
      goalsPerScenario: 100,
      months: 120,
      goalMonthEvaluations: runs * 100 * 120,
      conservationMismatches: 0,
      medianMs: percentile(0.5),
      p95Ms: percentile(0.95),
      maxMs: times.at(-1),
    },
    null,
    2,
  ),
);
