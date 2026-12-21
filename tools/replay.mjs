import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { parseBars, replay } from "./market-replay.mjs";

const sample = "Date,Open,High,Low,Close\n2024-02-28,9,10,8,9\n2024-02-29,10,11,9,10\n2024-03-01,12,13,12,12";
for (const bad of ["", sample.replace("02-29","02-30"), sample.replace("02-29","02-28"),
                   sample.replace("10,11","10,8"), sample.replace(",13,",",1e2,")]) {
  assert.throws(() => parseBars(bad));
}
const check = replay(parseBars(sample));
assert.deepEqual(check.map(x => x.price),[1001,1199]);
assert.equal(check.at(-1).cash,199999998);
console.log(JSON.stringify(replay(parseBars(readFileSync(process.argv[2] || 0,"utf8")))));
