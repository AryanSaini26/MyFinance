// Run after npm test in a sibling checkout of the pinned SaveWise version.
import assert from "node:assert/strict";
import { importCsv } from "../../../../savewise/dist/index.js";
import { parseBank } from "../../practice/public/myfinance/bank-file.mjs";

const mapping = {
  date: 0,
  description: 1,
  dateFormat: "YYYY-MM-DD",
  amount: 2,
};
const mixed = "Date,Description,Amount,Debit,Credit";
const fixture = (cols, values) => cols + "\n2026-04-01,Demo," + values;
const read = (csv, opts) => {
  const result = importCsv(csv, opts);
  assert.deepEqual(result.errors, []);
  assert.equal(result.parsed.length, 1);
  return Number(result.parsed[0].signedAmountMinor);
};
for (const [values, auto, signed] of [
  ["10,4,", -400, 1000],
  ["-10,,10", 1000, -1000],
  ["10,,4", 400, 1000],
  ["-4,4,", -400, -400],
  ["10,,10", 1000, 1000],
  ["-10,10,", -1000, -1000],
]) {
  const csv = fixture(mixed, values);
  assert.equal(read(csv), auto);
  assert.equal(read(csv, { mapping }), signed);
  assert.throws(() => parseBank(csv), /Both formats/);
  const [amount, debit, credit] = values.split(",");
  for (const [cols, fields, expected] of [
    ["Amount", amount, signed],
    ["Debit,Credit", debit + "," + credit, auto],
  ]) {
    const single = fixture("Date,Description," + cols, fields);
    assert.equal(read(single), expected);
    assert.equal(parseBank(single).entries[0].amount, expected);
  }
  console.log({ values, auto, signed, agree: auto === signed });
}
