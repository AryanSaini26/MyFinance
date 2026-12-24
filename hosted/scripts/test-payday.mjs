import assert from "node:assert/strict";
import {
  example,
  forecast,
  validate,
  dateAt,
} from "../public/payday/model.mjs";
const [normal, late] = [0, 7].map((d) => forecast(example, d));
assert.equal(normal.low.balance, 13000);
assert.equal(late.gap, 1500);
assert.equal(late.low.date, "2027-05-15");
assert.equal(
  forecast({ ...example, start: "2027-05-01", first: "2027-05-01", cash: "0" })
    .gap,
  182500,
);
for (const invalid of [
  null,
  {},
  { ...example, first: "2027-04-30" },
  { ...example, first: "2027-05-32" },
  { ...example, pay: "0.011" },
  { ...example, weekly: "" },
  { ...example, extra: 1 },
  { ...example, period: 7 },
  { ...example, rent: "-1" },
  { ...example, first: "2027-06-26" },
]) {
  assert.ok(Object.keys(validate(invalid)).length);
  assert.throws(() => forecast(invalid));
}
// Independent reference: cumulative totals from closed-form pay counts and calendar boundaries.
for (let n = 0; n < 1000; n++) {
  const start = dateAt("2023-10-01", n);
  const first = n % 56;
  const period = n % 3 ? 7 : 14;
  const cash = (n * 163) % 400000;
  const v = {
    ...example,
    cash: (cash / 100).toFixed(2),
    start,
    first: dateAt(start, first),
    period: String(period),
  };
  for (const d of [0, 7]) {
    const actual = forecast(v, d);
    let rent = 0,
      low = cash;
    for (let day = 0; day < 56; day++) {
      const iso = new Date(Date.parse(start) + day * 86400000);
      rent += iso.getUTCDate() === 1 ? 120000 : 0;
      const paid = Math.max(0, Math.ceil((day - first - d) / period));
      const before =
        cash - 48000 - rent - (1 + Math.floor(day / 7)) * 14500 + paid * 162000;
      low = Math.min(low, before);
      assert.equal(
        actual.days[day].balance,
        before +
          (day >= first + d && (day - first - d) % period === 0 ? 162000 : 0),
      );
    }
    assert.equal(actual.low.balance, low);
    assert.equal(actual.balance, cash + actual.income - actual.expenses);
  }
}
console.log(
  "Payday: 2,000 schedules, 112,000 daily balances and all pre-deposit lows match the reference.",
);
