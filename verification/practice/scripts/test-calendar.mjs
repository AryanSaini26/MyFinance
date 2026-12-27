import assert from "node:assert/strict";
import { example, project } from "../public/myfinance/cashflow.mjs";
import { spendingRoom, purchaseAt } from "../public/myfinance/calendar.mjs";

const month = "2027-05";
const forecast = project(month, example);
const rows = spendingRoom(forecast);
const friday = "2027-05-14";
assert.equal(rows[13].room, 13000);
assert.equal(forecast.days[13].balance, 175000); // Pay arrives after the purchase.
assert.equal(purchaseAt(rows, friday, 13000).protected, true);
assert.equal(purchaseAt(rows, friday, 13001).minimum, -1);
assert.equal(purchaseAt(rows, friday, 25000).next.date, "2027-05-15");
const saturday = purchaseAt(rows, "2027-05-15", 25000);
assert.equal(saturday.minimum, 121000);
assert.equal(saturday.day.lowDate, "2027-05-22");
assert.equal(saturday.next, null);
assert.equal(purchaseAt(rows, friday, 293501).next, null);
const cushion = spendingRoom(forecast, 10000);
assert.equal(cushion[13].room, 3000);
assert.equal(purchaseAt(cushion, friday, 3001).protected, false);
const late = spendingRoom(project(month,example,{},30,7));
const recovered = purchaseAt(late, "2027-05-22", 100);
assert.equal(recovered.fits, true);
assert.equal(recovered.protected, false);
assert.deepEqual(recovered.day.prior, {date:"2027-05-15",minimum:-1500});
assert.equal(purchaseAt(late, friday, 100).next.date, recovered.day.date);
assert.equal(purchaseAt(spendingRoom(forecast, 13001),"2027-05-22",1).protected,false);

for (const n of [-1,0.01,NaN,Infinity]) assert.throws(() => spendingRoom(forecast,n), RangeError);
for (const n of [0,-1,1.7,NaN,1e9+1]) assert.throws(() => purchaseAt(rows,friday,n), RangeError);
assert.throws(() => purchaseAt(rows, "2027-05-31", 1), RangeError);
const skipped = project(month,{...example,transfer:300000},{},30,0,0,undefined,{skipIfShort:true});
assert.throws(() => spendingRoom(skipped), /scheduled transfers/);

// Independent oracle: re-run the actual ledger for each candidate date at
// the boundary and one cent beyond, then search every date for the first fit.
let dates = 0;
for (const horizon of [30,60,90]) {
  for (const [opening,delay,buffer] of [[91000,7,0],[350000,0,10001],[0,0,1234],[400000,4,0]]) {
    const month = "2028-02";
    const schedule = {...example, opening, payday:month+"-14", transfer:10000, saveDay:29};
    const plans = {
      [month]:{bills:[{day:month+"-14",kind:4,amount:12000}],expenses:[{day:month+"-29",kind:3,amount:4999}]},
      "2028-03":{bills:[{day:"2028-03-01",kind:0,amount:5000}],expenses:[]},
    };
    const run = (cost, date) => project(month,schedule,plans,horizon,delay,cost,date);
    const input = run(0), snapshot = structuredClone(input);
    const days = spendingRoom(input,buffer);
    assert.deepEqual(input,snapshot);
    assert.equal(days[28].date,"2028-02-29");
    const fits = days.map(({date,room}, index) => {
      dates++;
      const supports = n => run(n,date).days.slice(index).every(d => d.minimum >= buffer);
      if (room) assert.equal(supports(room),true);
      assert.equal(supports(room + 1), false);
      const choice = purchaseAt(days,date,12345);
      const trial = run(12345,date);
      assert.equal(choice.protected, trial.low.balance >= buffer);
      assert.equal(choice.minimum, Math.min(...trial.days.slice(index).map(d => d.minimum)));
      return supports(12345);
    });
    days.forEach(({date},i) => {
      const choice = purchaseAt(days,date,12345);
      assert.equal(choice.fits,fits[i]);
      const j = fits.findIndex((ok,k) => ok && k>i);
      assert.equal(choice.next, !fits[i] && j>=0 ? days[j] : null);
    });
  }
}
console.log("Purchase calendar checked against the full ledger for",dates,"dates including leap day, delayed pay, bills and transfers.");
