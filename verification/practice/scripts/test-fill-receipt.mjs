import assert from "node:assert/strict";
import { fillReceipt } from "../public/myfinance/fill-receipt.mjs";
import { portfolio } from "../public/myfinance/ledger.mjs";

const t = Date.UTC(2026, 10, 4);
const base = {
  symbol: "BTC", source: "Kraken", side: "buy", at: t + 12000, quotedAt: t,
  units: 10000, px: 91000000000, levelSize: 30000,
};
const { rows } = portfolio([
  { ...base, id: "first" },
  { ...base, id: "other", symbol: "ETH" },
  { ...base, id: "last", kind: "stop-limit" },
]);
const fill = rows.at(-1);
const orders = [{ ...fill, status: "filled", created: t - 1, stop: 92000000000, limit: 93000000000 }];
const receipt = fillReceipt(fill, orders, rows);
const quote = Object.fromEntries(receipt.quote);
assert.equal(quote.Reference, "Kraken spot");
assert.equal(quote["Depth request"], "2026-11-04 00:00:00.000 UTC");
assert.equal(quote["Quote age"], "12,000 ms · within 12 s limit");
assert.equal(quote["Ask size"], "0.03 shown − 0.01 used = 0.02 left before fill");
assert.equal(Object.fromEntries(receipt.cash)["Account cash"], "$8,179.08 → $7,268.62");
assert.match(Object.fromEntries(receipt.order).Stop, /Trigger time and trigger quote were not saved/);
assert.equal(Object.fromEntries(receipt.order).Limit, "Maximum $93,000.00 · met");
assert.match(fillReceipt(fill).order[0][1], /Original order unavailable/);
assert.match(fillReceipt(fill, [{...orders[0], symbol:"ETH"}]).order[0][1], /Original order unavailable/);
const legacy = fillReceipt({ ...fill, quotedAt: undefined, levelSize: undefined, source: undefined });
assert.deepEqual(Object.fromEntries(legacy.quote), {
  Reference: "Venue not recorded", "Ask size": "Size not recorded", "Book time": "Not recorded",
  Execution: "2026-11-04 00:00:12.000 UTC", "Quote age": "Unavailable",
});
const age = at => Object.fromEntries(fillReceipt({ ...fill, at }).quote)["Quote age"];
assert.match(age(t + 12001), /outside 12 s/);
assert.match(age(t - 3000), /ahead by 3,000 ms · within 3 s/);
assert.match(age(t - 3001), /outside 3 s/);
const tiny = portfolio([{ ...base, units: 1000000, px: 123456 }]).rows[0];
assert.equal(Object.fromEntries(fillReceipt(tiny).cash).Gross, "1 × $0.123456 ≈ $0.12");
console.log("Verified fill provenance, shared depth, fee arithmetic, missing records and clock skew.");

import { replayFill } from "../public/myfinance/fill-receipt.mjs";
import { apply, blank } from "../public/myfinance/ledger.mjs";
const q={symbol:"BTC",source:"Kraken",bid:99000000,ask:100000000,at:t,buySize:2000000,sellSize:2000000};
const action={type:"trade",side:"buy",symbol:q.symbol,source:q.source,id:crypto.randomUUID(),
  units:1000000,reference:q.ask,reviewed:[t,q.bid,q.ask]};
const execution={...q,ask:100500000,at:t+100};
const current = apply(blank(),action,execution,t+200).fills[0];
assert.equal(replayFill(current).cashChange,-10055);
assert.equal(replayFill(current).met,true);
assert.equal(replayFill({...current,px:100000000}).met,false);
assert.equal(replayFill(fill),null);
assert.throws(()=>apply(blank(),action,{...execution,ask:100500001},t+200),/0.5%/);
assert.throws(()=>apply(blank(),action,{...execution,at:t+13000},t+13000),/expired/);
assert.throws(()=>apply(blank(),{...action,reviewed:[t,q.bid,q.ask-1]},q,t),/changed/);
const pending=apply(blank(),{...action,type:"submit",kind:"stop-limit",stop:101000000,limit:101500000},q,t);
const fired=apply(pending,{type:"check"},{...q,ask:102000000,at:t+400},t+450);
assert.equal(fired.orders[0].status,"triggered");
const done=apply(fired,{type:"check"},{...q,ask:101200000,at:t+700},t+750);
const saved=JSON.parse(JSON.stringify(done.fills[0]));
assert.equal(replayFill(saved).met,true);
assert.equal(replayFill({...saved,trigger:[t+400,q.bid,100000000]}).met,false);
assert.match(Object.fromEntries(fillReceipt(portfolio([saved]).rows[0]).order)["Trigger book"],/Spread \$3.00/);
