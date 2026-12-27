import assert from "node:assert/strict";
import { replayStudy } from "../public/myfinance/fill-study.mjs";

const first = replayStudy();
assert.deepEqual(first.map(r => r.delay), [0, 100, 300, 750, 1500]);
assert.deepEqual(first.map(r => r.reason), ["full", "full", "size", "price", "full"]);
assert.deepEqual(first[2], {
  delay:300, reason:"size", filled:0, possible:30_000, unfilled:20_000,
  ask:60_016e6, available:30_000, amount:180_048, fee:90, total:180_138,
});
assert.equal(first[0].total, 300150);
assert.equal(first[1].available, 50000); // Exactly enough size.
assert.equal(first[3].ask - 60_018e6, 5e6);
assert.equal(first[4].filled, 50000); // Waiting longer can also help.
const limit = replayStudy({spread:2})[3];
assert.equal(limit.ask, 60_018e6);
assert.equal(limit.filled, 50000); // Buy limit is inclusive.
assert.equal(replayStudy({spread:16})[2].reason, "size");
assert.equal(replayStudy({spread:40})[1].reason, "price");
assert.equal(replayStudy({depth:0})[2].reason, "empty");
assert.equal(replayStudy({depth:75})[2].fee, 68); // $1,350.36 rounds up.
for (const options of [{spread:1}, {spread:"12"}, {depth:-25}, {depth:NaN},
  {depth:101}, {depth:0.1}, {feed:"unknown"}, {feed:"constructor"}]) {
  assert.throws(() => replayStudy(options), RangeError);
}

// Independent whole-dollar tape and micro-BTC arithmetic. Every control
// combination must satisfy the limit, finite-size and fee rules on each row.
let cases = 0;
for (const feed of ["fresh","stale","missing"]) {
  for (const spread of [2,12,16,40]) for (const depth of [0,25,50,75,100]) {
    const rows = replayStudy({feed, spread, depth});
    assert.equal(rows.length, 5);
    rows.forEach((row, i) => {
      const dollars = [59994,60002,60010,60017,59996][i] + spread / 2;
      const available = [800,500,300,600,700][i] * depth;
      const fresh = feed === "fresh";
      const possible = fresh && dollars <= 60018 ? Math.min(available, 50000) : 0;
      const amount = Math.round(possible * dollars / 10000);
      const fee = Math.round(amount / 2000);
      assert.equal(row.ask, fresh ? dollars * 1e6 : null);
      assert.equal(row.available, fresh ? available : null);
      assert.equal(row.filled, possible === 50000 ? 50000 : 0);
      assert.equal(row.possible, possible);
      assert.equal(row.unfilled, 50000 - possible);
      assert.equal(row.amount, amount);
      assert.equal(row.fee, fee);
      assert.equal(row.total, amount + fee);
      if (!fresh) assert.equal(row.reason, feed);
      cases++;
    });
  }
}
assert.equal(cases, 300);
const modified = replayStudy();
modified[0].filled = 0;
modified.pop();
assert.deepEqual(replayStudy(), first); // No order state survives a replay.
console.log("Order replay · 300 independent arrival checks passed");
