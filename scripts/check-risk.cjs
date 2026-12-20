const assert = require("node:assert/strict");
const path = require("node:path");
const bundle = path.join(process.env.RUNNER_TEMP, "paired.cjs");
require("esbuild").buildSync({
  entryPoints: ["apps/web/src/lib/planning.ts"],
  platform: "node",
  bundle: true,
  outfile: bundle,
});
const { simulate } = require(bundle);
async function check() {
  const input = {
    start: 25000,
    monthly: 2500,
    annual: 0.05,
    sigma: 0.2,
    crash: 0.35,
    at: 349,
    gap: 3,
    rent: 200,
    extra: 75,
    lostIncome: 6000,
    bonus: 5000,
    bonusMonth: 2,
    delay: 5,
    fxLoss: 0.07,
    due: Array.from({ length: 360 }, (_, i) => (i % 21 === 3 ? 6570 : 0)),
    seed: 24890,
  };
  const endpoint = "http://127.0.0.1:18080/risk";
  const post = (count, offset, key = process.env.SYNC_SERVICE_SECRET) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ input, count, offset }),
      signal: AbortSignal.timeout(5000),
    });
  assert.equal((await post(1, 0, "wrong")).status, 401);
  assert.equal((await post(251, 1750)).status, 400);
  const expected = simulate(input, 0, 2000);
  let max = 0;
  for (let offset = 0; offset < 2000; offset += 250) {
    const r = await post(250, offset);
    assert.equal(r.status, 200);
    const actual = await r.json();
    assert.equal(actual.paths.length, 250);
    for (const key of ["baseReserve", "stressReserve"])
      assert.equal(actual[key], expected[key]);
    actual.paths.forEach((pair, i) => {
      for (let j = 0; j < 2; j++) {
        const reference = expected.paths[offset + i][j];
        const delta = Math.abs(pair[j] - reference);
        max = Math.max(max, delta);
        assert.equal(Math.round(pair[j] * 100), Math.round(reference * 100));
      }
    });
  }
  console.log(
    "Go HTTP and TypeScript matched 2,000 paired paths to the cent. Maximum absolute difference",
    max,
  );
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
