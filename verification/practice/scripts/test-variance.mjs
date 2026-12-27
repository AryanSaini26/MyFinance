import assert from "node:assert/strict";
import {apply, blank} from "../public/myfinance/ledger.mjs";
import {example} from "../public/myfinance/cashflow.mjs";
import {postBatch, undoBatch} from "../public/myfinance/statement.mjs";
import {comparePayment, matchedBills} from "../public/myfinance/variance.mjs";

const month = "2027-05", id = crypto.randomUUID();
const options = s => ({month, months:s.months});
const base = apply(blank(), {month, type:"plan", income:20000, goal:0, limits:[0,0,0,0,8000,0]});
const reserved = apply(base, {month, type:"bill", id, amount:8000, day:month+"-14", kind:4});
assert.deepEqual(matchedBills(options(reserved)), []);
const pair = apply(reserved, {month, type:"expense", id:crypto.randomUUID(), day:month+"-16", amount:8800, kind:4});
const bill = s => s.months[month].bills[0];
const expense = s => s.months[month].expenses[0];
const snapshot = structuredClone(pair);
const result = comparePayment(options(pair), bill(pair), expense(pair));
assert.equal(result.days, 2);
assert.equal(result.cents, 800);
assert.deepEqual([result.expected.available, result.same.available, result.separate.available], [12000,11200,3200]);
assert.equal(result.same.spent, result.separate.spent);
assert.equal(result.same.reserved, 0);
assert.equal(result.separate.reserved, 8000);
assert.equal(result.same.low, undefined);
assert.deepEqual(pair, snapshot);
assert.throws(() => comparePayment(options(pair), bill(pair), {...expense(pair)}));
assert.throws(() => comparePayment(options(pair), {...bill(pair),id:"missing"}, expense(pair)));

// A paid bill keeps its own identity even after the amount is amended.
const paid = apply(reserved, {month, type:"pay",id,paidOn:month+"-16"});
const amended = apply(paid, {month, type:"amend", target:"expense", id, amount:8800, day:month+"-16",kind:4});
const history = matchedBills(options(amended));
assert.equal(history.length,1);
assert.equal(history[0].bill.amount,8000);
assert.equal(history[0].expense.amount,8800);
assert.deepEqual(matchedBills(options(JSON.parse(JSON.stringify(amended)))), history);
const withCalendar = apply(amended, {month, type:"schedule",
  flow:{...example, opening:8500,pay:0,moving:0,rent:0,weekly:0}});
const compare = comparePayment(options(withCalendar),history[0].bill,expense(withCalendar));
assert.equal(compare.expected.low.balance,500);
assert.equal(compare.expected.gap,null);
assert.equal(compare.same.gap.date,month+"-16");
assert.equal(compare.same.low.balance,-300);
assert.equal(compare.same.available,11200);
assert.equal(compare.settled,true);
assert.deepEqual(matchedBills(options(base)),[]);
assert.deepEqual(matchedBills(options(amended)),history);
const removed = apply(amended, {month,type:"remove",id});
assert.deepEqual(matchedBills(options(removed)),[]);
const reused = apply(removed, {type:"expense",month,id,kind:4,amount:8000,day:month+"-14",reservation:history[0].bill});
assert.deepEqual(matchedBills(options(reused)),[]);
const cross = apply(reserved, {type:"plan",month:"2027-06",income:20000,goal:0,limits:[0,0,0,0,0,0]});
const moved = apply(cross,{month,type:"pay",id,paidOn:"2027-06-01"});
assert.deepEqual(matchedBills({months:moved.months,month:"2027-06"}),[]);

// Identical amounts stay independent unless a statement choice links an ID.
const second = apply(reserved,{month,type:"bill",id:crypto.randomUUID(),day:month+"-05",kind:4,amount:8000});
const [posted,proof] = postBatch(second, month, {rows:[
  {day:month+"-12", amount:8000,kind:4,billId:id},
  {day:month+"-14", amount:8000,kind:4,choice:"purchase"},
]});
const imported = options(posted);
const matches = matchedBills(imported);
assert.equal(matches.length,1);
const linked = comparePayment(imported,matches[0].bill,matches[0].expense);
assert.equal(linked.days,-2);
assert.equal(linked.same.spent,16000);
assert.equal(linked.same.reserved,8000);
assert.equal(linked.same.available,-4000);
assert.equal(linked.expected.available,-4000);
assert.deepEqual(matchedBills(options(undoBatch(posted,proof))),[]);
console.log("Forecast vs actual passed for manual and imported matches, unrelated equal amounts, undo, date shifts, corrections, shortfalls and durable receipts.");
