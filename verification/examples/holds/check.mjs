import assert from "node:assert/strict";
import { candidates } from "./compare.mjs";
const base = {
  source: "feed",
  connection: "demo",
  account: "A",
  currency: "CAD",
  amount: -1250,
};
const row = (id, day, changes = {}) => ({
  ...base,
  id,
  day: "2026-12-" + String(day).padStart(2, "0"),
  ...changes,
});
const a = row("A1", 10),
  b = row("A2", 11),
  x = row("X", 11),
  y = row("Y", 13);
const ambiguous = {
  status: "ambiguous",
  ids: ["A1", "A2"],
  canBeUnpaired: false,
};
const only = (id) => ({ status: "candidate", ids: [id], canBeUnpaired: false });
const none = { status: "unmatched", ids: [], canBeUnpaired: true };
assert.deepEqual(candidates([a, b], [x]), [ambiguous]);
assert.deepEqual(candidates([a, b], [x, y]), [only("A1"), only("A2")]);
assert.deepEqual(candidates([b, a], [y, x]), [only("A2"), only("A1")]);
assert.deepEqual(
  candidates([a], [x, row("Z", 12)]),
  Array(2).fill({ status: "ambiguous", ids: ["A1"], canBeUnpaired: true }),
);
assert.deepEqual(candidates([a], [row("Z", 9), y]), [none, none]);
for (const diff of [
  { currency: "USD" },
  { account: "B" },
  { source: "second" },
  { connection: "other" },
  { amount: 1250 },
  { amount: -1251 },
]) {
  assert.deepEqual(candidates([a], [{ ...x, ...diff }]), [none]);
}
assert.deepEqual(
  candidates([a, { ...a, account: "B" }], [x, { ...x, account: "B" }]),
  [only("A1"), only("A1")],
);
assert.throws(() => candidates([a, a], [x]), /duplicate/);
assert.throws(() => candidates([{ ...a, account: "" }], [x]), /scope/);
assert.deepEqual(candidates([row("P", 31)], [{ ...x, day: "2027-01-02" }]), [
  only("P"),
]);
console.log(
  "All 15 checks passed. Two holds and one booking:",
  candidates([a, b], [x]),
);
console.log("After a second booking:", candidates([a, b], [x, y]));
