import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { purchases, meetings, fills, fixture } from "../public/myfinance/review-cases.mjs";
import { importPurchases, orderReview, portfolioReview, reviewKey } from "../public/myfinance/review-engine.mjs";
import { readHandoff } from "../public/myfinance/review-room.mjs";

const cases = [...purchases,...fills,...meetings];
const exported = JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("review-case.mjs", import.meta.url)), "--all"]));
assert.deepEqual(exported, cases.map(fixture));
assert.deepEqual(exported,JSON.parse(readFileSync(new URL("../../review-cases.json",import.meta.url),"utf8")));
assert.equal(new Set(exported.map(c=>c.id)).size,17);
const review = {bank:importPurchases,fills:orderReview,portfolio:portfolioReview};
for (const item of exported) {
  const check = review[item.kind];
  const full = check(item);
  const state = item.id==="missing" ? "mismatch" :
    ["conflict","fill-conflict","identity","gap","rotated"].includes(item.id) ? "review" : "checked";
  assert.equal(item.expectedReview,state,item.id);
  assert.equal(full.status,state,item.id);
  if (state==="checked") assert.deepEqual(full.actual,item.expected,item.id);
  for(let i=0;i<=item.events.length;i++) {
    const partial = check(structuredClone(item),i);
    assert.deepEqual(partial.log,full.log.slice(0,i),item.id);
    assert.deepEqual(check(structuredClone(item)),full);
  }
  assert.throws(()=>check(item,item.events.length+1));
}

const bank = id=>fixture(purchases.find(c=>c.id===id));
const sample = bank("rotated");
const decisions = new Map();
const key = reviewKey(sample,1);
for (const possible of sample.alternatives) {
  decisions.set(key,possible.decision);
  sample.events[0].note = "Roommates";
  sample.events[0].category = "Dining";
  const r = importPurchases(sample,2,decisions);
  assert.equal(r.status,"manual");
  assert.equal(r.actual.CAD,possible.CAD);
  assert.equal(r.posted[0].note,"Roommates");
  assert.equal(r.posted[0].category,"Dining");
}
sample.events[1].cents++;
assert.equal(importPurchases(sample,2,decisions).status,"review");
assert.equal(importPurchases(bank("changed")).posted[0].note,"Study group");
const pending = bank("retry");
pending.events[1].source = null;
assert.equal(importPurchases(pending).held,1);
pending.events[1].cents = Number.MAX_SAFE_INTEGER;
assert.throws(()=>importPurchases(pending));
for (const c of purchases.filter(x=>!["rotated","conflict"].includes(x.id))) {
  const retry = fixture(c);
  retry.events.push(...c.events);
  assert.deepEqual(importPurchases(retry).actual,c.expected);
}
const example = fixture(fills[0]);
const replay = orderReview(example);
assert.equal(replay.naive,75);
assert.equal(replay.naiveCash,25000);
assert.equal(replay.actual.USD,50000);
assert.deepEqual(replay.log.map(e=>e.shares),[25,25,50,50]);
assert.equal(orderReview(fills[1]).actual.shares,75);
assert.equal(orderReview(fills[3],2).remaining,25);
assert.equal(orderReview(fills[4]).log[2].delta,5000);
assert.equal(orderReview(fills[7]).actual.USD,50050);
for(const item of fills.filter(c=>orderReview(c).status==="checked")) {
  // Redeliver each message as the first report after a reconnect.
  for(let i=0;i<item.events.length;i++) {
    const copy = fixture(item);
    copy.events.splice(i+1,0,{...copy.events[i],restart:true});
    assert.deepEqual(orderReview(copy).actual,item.expected);
    assert.equal(orderReview(copy).status,"checked");
  }
}
example.expected.USD++;
assert.equal(orderReview(example).status,"mismatch");
example.events[0].price = 1001;
assert.throws(()=>orderReview(example));

const may = portfolioReview(meetings[0]), gap = portfolioReview(meetings[1]), june = portfolioReview(meetings[2]);
assert.equal(may.change,52300);
assert.deepEqual(may.bridge,{fx:5000,market:-2700,income:0,net:2300});
assert.deepEqual(may.log.map(x=>x.value),[180000,180000,null,180000,182300]);
assert.equal(gap.actual.value,null);
assert.equal(gap.bridge,null);
assert.equal(gap.inTransit,20);
assert.equal(june.start,may.actual.value);
assert.deepEqual(june.bridge,{fx:-2940,market:2640,income:1056,net:756});
const tampered = fixture(meetings[0]);
tampered.expected.destination--;
assert.equal(portfolioReview(tampered).bridge,null);
tampered.events[3].shares--;
assert.throws(()=>portfolioReview(tampered));
assert.throws(()=>readHandoff(JSON.stringify({meeting:"gap",decision:"review",close:{}})));
console.log("17 fictional histories, restarts, revisions, ambiguity and independent closing records passed.");
