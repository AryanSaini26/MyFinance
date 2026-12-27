import assert from "node:assert/strict";
import { example, sampleMonth, project, dateAt } from "../public/myfinance/cashflow.mjs";
import { paydayStudy } from "../public/myfinance/paydays.mjs";

const opts = {month:sampleMonth, schedule:example, horizon:30, buffer:0, plans:{}};
const study = paydayStudy(opts);
assert.equal(study.safeThrough,0);
assert.equal(study.cases[0].balance,293500);
assert.equal(study.cases[1].count,1); // before the same day's deposit
assert.equal(study.cases[1].first,"2027-05-15");
assert.equal(study.cases[1].balance,293500);
assert.equal(study.cases[7].balance,131500);
assert.equal(study.cases[7].limit,14000);
assert.equal(study.cases[7].count,7);
assert.equal(paydayStudy({...opts,buffer:13001}).safeThrough,-1);
assert.equal(paydayStudy({...opts,buffer:13000}).safeThrough,0);
assert.equal(paydayStudy({...opts,schedule:{...example,opening:500000}}).safeThrough,14);

// Independent prefix audit using the event stream rather than daily
// summaries. Count the opening low as well as pre-deposit debits.
let checked = 0;
for (const horizon of [30,60,90]) for (const every of [0,7,14,30])
for (const skipIfShort of [false,true]) for (const buffer of [0, 1, 13000, 40001]) {
  const month = "2028-01", extraDate = dateAt(month + "-01", horizon - 1);
  const schedule = {...example, every, payday:"2028-01-31", transfer:20003, saveDay:29, opening:245200};
  const plans = {"2028-02":{expenses:[{day:"2028-02-01",kind:3,amount:3801}],bills:[{day:"2028-02-29",kind:4,amount:9600}]}};
  const args = {month,schedule,plans,horizon,extra:21789,extraDate,skipIfShort,buffer};
  const {cases, safeThrough} = paydayStudy(args);
  let safe = -1;
  for (const [n,c] of cases.entries()) {
    const r = project(month,schedule,plans,horizon,n,args.extra,extraDate,{skipIfShort});
    let bal = schedule.opening, low = bal;
    const affected = [];
    for (let i=0; i<horizon; i++) {
      const date = dateAt(month+"-01", i);
      let atRisk = bal < buffer;
      for (const e of r.events.filter(e => e.date === date)) {
        bal += e.amount;
        low = Math.min(low,bal);
        if (bal < buffer) atRisk = true;
      }
      if (atRisk) affected.push(date);
    }
    if (!affected.length && safe === n-1) safe = n;
    assert.deepEqual([c.count,c.first,c.low.balance,c.balance],[affected.length,affected[0],low,bal]);
    if (skipIfShort) assert.equal(c.limit,null);
    else if (c.limit !== null) {
      const run = weekly => project(month,{...schedule, weekly},plans,horizon,n,args.extra,extraDate).low.balance;
      assert.ok(run(c.limit) >= buffer);
      if (c.limit < schedule.weekly) assert.ok(run(c.limit+1)<buffer);
    }
    checked++;
  }
  assert.equal(safeThrough,safe);
}
console.log("Payday comparison passed across",checked,"ledger replays");
