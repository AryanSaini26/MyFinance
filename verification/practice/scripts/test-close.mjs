import assert from "node:assert/strict";
import {
  decodeClose,
  encodeClose,
  example,
  workshop,
  exposure,
  header,
  parseRows,
  reviewClose,
  serializeRows,
} from "../public/myfinance/close-model.mjs";

const state = (match = "") => ({ ...example, csv: example.csv + match });
const initial = reviewClose(example);
assert.deepEqual(
  [initial.low, initial.high, initial.status, initial.question.rank],
  [96000, 104000, "depends", 2],
);
for (const [ref, status, low, high] of [
  ["A", "fits", 104000, 104000],
  ["B", "fits", 104000, 104000],
  ["ANY", "fits", 104000, 104000],
  ["NONE", "short", 96000, 96000],
  ["", "depends", 96000, 104000],
]) {
  const input = state(ref),
    result = reviewClose(input);
  assert.deepEqual([result.status, result.low, result.high], [status, low, high]);
  assert.deepEqual(reviewClose(decodeClose(encodeClose(input))), result);
}
assert.deepEqual([reviewClose(workshop).question.debit.id, reviewClose(workshop).question.rank], ["P2", 2]);
assert.equal(reviewClose({ ...example, proposed: "960" }).status, "fits");
assert.equal(reviewClose({ ...example, proposed: "1040" }).status, "depends");
assert.equal(reviewClose({ ...example, proposed: "1040.01" }).status, "short");
assert.equal(reviewClose({ ...example, posted: "-0.01" }).low, -16001);
for (const scope of ["incomplete", "grouped"]) {
  const result = reviewClose({ ...example, scope });
  assert.equal(result.status, "unknown");
  assert.equal(result.low, undefined);
}
assert.equal(reviewClose({ ...example, csv: example.csv.split("\n").slice(0, 2).join("\n") }).low, 104000);
const duplicate = example.csv + "\ndebit,D1,Club,CAD,2027-04-07,80.00,";
assert.equal(parseRows(duplicate).repeated, 1);
assert.equal(reviewClose({ ...example, csv: duplicate }).high, 104000);
assert.throws(() => parseRows(duplicate + "A"), /different details/);
for (const posted of ["", "0.001", "Infinity", "1e4", "2,000", "1.234", "NaN", "10000000000", 1.5, undefined])
  assert.throws(() => reviewClose({ ...example, posted }));
for (const csv of [
  example.csv.replace(",CAD,", ",USD,"),
  example.csv.replace(",Club,", ",Other,"),
  example.csv.replace("2027-04-04", "2027-02-29"),
  example.csv.replace("80,", "-80,"),
  example.csv.replace("A,Club", "ANY,Club"),
  example.csv.replace("A,Club", "<b>X</b>,Club"),
  example.csv + "A,extra",
  example.csv + "NOCLAIM",
  example.csv.replace("2027-04-07", "2027-04-01") + "ANY",
  duplicate.replace("D1,Club,CAD,2027-04-07,80,", "D2,Club,CAD,2027-04-07,80,A") + "A",
  header + "\n" + Array.from({ length: 81 }, (_, i) => "claim,C" + i + ",C,CAD,2027-04-01,1,").join("\n"),
  "x".repeat(32769),
])
  assert.throws(() => reviewClose({ ...example, csv }));
for (const text of [
  "unknown",
  "{}",
  JSON.stringify({ ...example, schema: "myfinance.club.v1", status: "fits" }),
  JSON.stringify({ ...example, schema: "myfinance.club.v1", csv: "<script>" }),
  " ".repeat(32769),
])
  assert.throws(() => decodeClose(text));

// Independent exhaustive specification. Enumerate every assignment, including
// unrelated debits. Never call the production parser or matcher for the oracle.
function enumerate(claims, debits) {
  const results = [];
  function walk(index, used, pairs) {
    if (index === debits.length) {
      const open = claims.filter((c) => !used.includes(c.id));
      const left = 1300 - open.reduce((a, c) => a + c.cents, 0);
      results.push({ left, pairs, unpaid: open.map((c) => c.id) });
      return;
    }
    const d = debits[index];
    if (!d.match || d.match === "NONE") walk(index + 1, used, pairs);
    for (const c of claims) {
      if (used.includes(c.id) || d.date < c.date || c.cents !== d.cents) continue;
      if (d.match && d.match !== "ANY" && d.match !== c.id) continue;
      walk(index + 1, [...used, c.id], { ...pairs, [d.id]: c.id });
    }
  }
  walk(0, [], {});
  return results;
}
let valid = 0,
  rejected = 0,
  placements = 0;
function compare(claims, debits) {
  const expected = enumerate(claims, debits);
  const build = (rows) => ({ posted: "13", proposed: "10", scope: "complete", csv: serializeRows(rows) });
  const original = build([...claims, ...debits]);
  if (!expected.length) {
    assert.throws(() => reviewClose(original), /conflict/i);
    rejected++;
    return;
  }
  valid++;
  placements += expected.length;
  const r = reviewClose(original);
  const check = (answer, assignments) => {
    const low = Math.min(...assignments.map((a) => a.left));
    const high = Math.max(...assignments.map((a) => a.left));
    assert.deepEqual(
      [answer.low, answer.high, answer.status],
      [low, high, low >= 1000 ? "fits" : high < 1000 ? "short" : "depends"],
    );
    for (const [witness, cash] of [
      [answer.lower, low],
      [answer.upper, high],
    ]) {
      const cases = assignments.filter((a) => a.left === cash);
      assert(
        cases.some(
          (a) =>
            Object.keys(a.pairs).length === witness.paid.size &&
            [...witness.paid].every(([d, c]) => a.pairs[d] === c) &&
            a.unpaid.join(",") === witness.unpaid.map((c) => c.id).join(","),
        ),
      );
    }
  };
  check(r, expected);
  if (r.question) {
    const possible = [...new Set(expected.map((a) => a.pairs[r.question.debit.id]).filter(Boolean))].sort();
    assert.deepEqual(
      r.question.options.map((c) => c.id),
      possible,
    );
  }
  if (r.question?.yes) {
    const id = r.question.debit.id;
    check(
      r.question.yes,
      expected.filter((a) => a.pairs[id]),
    );
    check(
      r.question.no,
      expected.filter((a) => !a.pairs[id]),
    );
  }
  const again = reviewClose(build([...debits, ...claims].reverse()));
  assert.deepEqual(again, r);
  const retried = reviewClose(build([...debits, ...claims, ...debits, ...claims]));
  assert.deepEqual({ ...retried, repeated: 0 }, r);
}
function row(kind, id, cents, date, match = "") {
  return { kind, id, account: "T", currency: "CAD", date: "2027-04-0" + date, cents, match };
}
const modes = ["", "ANY", "NONE", "A", "B"];
for (let mask = 0; mask < 256; mask++) {
  const make = (i, kind, id, match) =>
    row(kind, id, mask & (1 << i) ? 105 : 200, mask & (16 << i) ? 1 : 2, match);
  for (const m1 of modes)
    for (const m2 of modes)
      compare(
        [make(0, "claim", "A"), make(1, "claim", "B")],
        [make(2, "debit", "X", m1), make(3, "debit", "Y", m2)],
      );
}
// Larger graphs include alternating paths and three amounts.
let seed = 41;
const next = (n) => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
for (let i = 0; i < 500; i++) {
  const claims = Array.from({ length: 5 }, (_, n) =>
    row("claim", "C" + n, [99, 100, 125][next(3)], 1 + next(3)),
  );
  const debits = Array.from({ length: 5 }, (_, n) => {
    const c = claims[next(5)];
    return row("debit", "D" + n, c.cents, 2 + next(3), ["", "", "", "ANY", "NONE", c.id][next(6)]);
  });
  compare(claims, debits);
}
assert.equal(valid + rejected, 6900);
assert(valid > 1000 && rejected > 1000);
console.log(
  "Club close oracle:",
  valid,
  "feasible cases,",
  placements,
  "assignments,",
  rejected,
  "inconsistent cases rejected. Reordering and repeat import agree.",
);
const paper = (ordered, executed, cancelled = "") =>
  exposure({ ordered: String(ordered), executed: String(executed), cancelled: String(cancelled) });
assert.deepEqual(paper(100, 40, 35), { size: 100, booked: 40, final: true, low: 65, high: 65, missing: 25 });
let triples = 0;
for (let size = 1; size <= 30; size++)
  for (let booked = 0; booked <= size; booked++) {
    const pending = paper(size, booked);
    assert.deepEqual([pending.low, pending.high, pending.final], [booked, size, false]);
    for (let off = 0; off <= size; off++) {
      triples++;
      if (booked + off > size) assert.throws(() => paper(size, booked, off));
      else {
        const f = paper(size, booked, off);
        assert.equal(f.low, f.high);
        assert.equal(f.missing + booked + off, size);
      }
    }
  }
for (const args of [
  [0, 0],
  [1, 2],
  [1, -1],
  [1, 0, -1],
  [1, 0.5],
  ["12e1", 0],
  [10, 1, "NaN"],
])
  assert.throws(() => paper(...args));
console.log("Paper exposure:", triples, "order, execution and cancellation combinations verified.");
