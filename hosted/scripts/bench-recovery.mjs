import { buildSync } from "esbuild";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("work", { recursive: true });
buildSync({
  entryPoints: ["lib/planning.ts"],
  bundle: true,
  platform: "node",
  outfile: "work/recovery.cjs",
});
const { simulate } = createRequire(import.meta.url)("../work/recovery.cjs");
const p = {
  start: 25000,
  monthly: 3000,
  due: Array.from({ length: 360 }, (_, i) => (i % 36 === 9 ? 2200 : 0)),
  annual: 0.05,
  sigma: 0.16,
  crash: 0.3,
  at: 264,
  gap: 1,
  lostIncome: 2500,
  rent: 250,
  extra: 300,
  seed: 42,
};
const results = [];
for (let i = -2; i < 10; i++) {
  p.seed = 42 + i;
  const saved = simulate(p, 0, 1750);
  const t0 = performance.now(),
    full = simulate(p, 0, 2000),
    t1 = performance.now();
  const part = simulate(p, 1750, 250),
    joined = { ...part, paths: saved.paths.concat(part.paths) },
    t2 = performance.now();
  assert.deepEqual(joined, full);
  if (i >= 0)
    results.push({ seed: p.seed, fullMs: t1 - t0, resumeMs: t2 - t1 });
}
const median = (key) => {
  const sorted = results.map((x) => x[key]).sort((a, b) => a - b);
  return (sorted[4] + sorted[5]) / 2;
};
const profile = {
  node: process.version,
  months: 360,
  paths: 2000,
  previouslySaved: 1750,
  warmups: 2,
  matched: results.length,
  fullMedianMs: median("fullMs"),
  resumeMedianMs: median("resumeMs"),
  results,
};
writeFileSync("work/recovery.json", JSON.stringify(profile, null, 2));
console.log(
  profile.fullMedianMs,
  profile.resumeMedianMs,
  "median milliseconds. 20,000 pairs equal after checkpoint resume",
);
