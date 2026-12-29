import assert from "node:assert/strict";
import {
  header,
  example,
  collision,
  reviewTransfers,
  quoteDelta,
  syntheticFixture,
} from "../public/myfinance/transfer-model.mjs";

const whole = reviewTransfers([example]);
const [h, buy, out, arrival, sell] = example.split("\n");
const first = [h, buy, out].join("\n");
const second = [h, arrival, sell].join("\n");
for (const input of [
  [first, second],
  [second, first],
  [h + "\n" + [arrival, buy, out, sell].join("\n")],
  [example, example],
]) {
  const review = reviewTransfers(input);
  assert.deepEqual(review.pairs, whole.pairs);
  assert.deepEqual(review.totals, { cad: 137500, usd: 100270 });
  assert.deepEqual(quoteDelta(review, "0.72"), {
    alternate: 99000,
    delta: 1270,
  });
}
assert.equal(reviewTransfers([example, example]).duplicates, 4);
assert.equal(
  quoteDelta(reviewTransfers([example.replace("1375.00", "0.01")]), "0.5")
    .alternate,
  1,
);
for (const bad of ["0", "-1", "3.1e-4", "100", "0.1234567", "Infinity", ""])
  assert.throws(() => quoteDelta(whole, bad));
for (const raw of [
  first,
  second,
  example.replaceAll("J1", ""),
  example.replace("J1", "other"),
  collision,
]) {
  const r = reviewTransfers([raw]);
  assert.equal(r.totals, null);
  assert.throws(() => quoteDelta(r, "1"));
}
const double = reviewTransfers([collision]);
assert.equal(double.possible(double.pending[0]).length, 2);
const choices = new Map([["O1", "I2"]]);
const left = reviewTransfers([collision], choices);
assert.equal(left.ready, false);
assert.equal(left.possible(left.pending[0]).length, 1);
choices.set("O2", "I2");
assert.throws(() => reviewTransfers([collision], choices), /unavailable/);
choices.set("O2", "I1");
const done = reviewTransfers([collision], choices);
assert.equal(done.pairs[0].sell.cents, 99135);
assert.equal(done.ready, true);
assert.deepEqual(done.totals, { cad: 276900, usd: 199405 });
const synthetic = syntheticFixture(double);
assert.doesNotMatch(synthetic, /May|Jun|FUND|2026|1394|1002.70/);
assert.equal(reviewTransfers([synthetic]).pending.length, 2);
assert.equal(reviewTransfers([syntheticFixture(whole)]).ready, true);
assert.throws(
  () => reviewTransfers([example, example.replace("1375.00", "1.00")]),
  /conflicting/,
);
for (const broken of [
  header,
  header + "\n",
  "x".repeat(513000),
  example.replace("May", "<img src=x>"),
  example.replace("May", "=cmd"),
  example.replace("05-28", "02-29"),
  example.replace("05-29", "05-01"),
  example.replace("1375.00", "3.1415"),
  example.replace("FUND", "stock"),
  example.replace("100", "100.2"),
  example.replace("100", "0"),
  example.replace("CAD", "USD"),
  example.replace("CAD,0", "CAD,4"),
  example.replace("1375.00", "0"),
  example.replaceAll("L1", "L2"),
  example.replaceAll("2026-06-01", "2026-03-01"),
  example.replace("1375.00,", "1375.00,PRIVATE"),
  collision.replaceAll("CAD,0,", "CAD,0,dup"),
])
  assert.throws(() => reviewTransfers([broken]));
const many = [h];
for (let i = 0; i < 700; i++)
  for (const row of [buy, out, arrival, sell]) {
    const cols = row.split(",");
    for (const idx of [0, 4, 9]) if (cols[idx]) cols[idx] += i;
    many.push(cols.join(","));
  }
const batch = reviewTransfers([many.join("\n")]);
assert.equal(batch.pairs.length, 700);
assert.deepEqual(batch.totals, { cad: 96250000, usd: 70189000 });
console.log(
  "Brokerage review passed: split/reversed files, duplicates, conflicting evidence, quote rounding, synthetic export, 700 pairs",
);
