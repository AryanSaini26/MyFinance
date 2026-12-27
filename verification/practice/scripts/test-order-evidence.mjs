import assert from "node:assert/strict";
import {
  apply,
  blank,
  portfolio,
  quote,
  retryStatus,
} from "../public/myfinance/ledger.mjs";
import { match, skipReason, snapshot } from "../public/myfinance/orders.mjs";
import { fillReceipt, replayFill } from "../public/myfinance/fill-receipt.mjs";
import { reflected } from "../public/myfinance/review.mjs";

const t = Date.UTC(2026, 10, 4);
const id = () => crypto.randomUUID();
const book = (ms, bid, ask, size = 3) =>
  quote("BTC", "Kraken", t + ms, bid, ask, size, size);
const initial = book(0, 99, 100);
const buy = {
  type: "trade",
  id: id(),
  symbol: "BTC",
  source: "Kraken",
  side: "buy",
  units: 1e6,
  reference: initial.ask,
  reviewed: snapshot(initial),
};
const bought = apply(blank(), buy, initial, t);
const roundTrip = (state) => JSON.parse(JSON.stringify(state));

for (const side of ["buy", "sell"]) {
  const bid = side === "sell";
  const order = {
    ...buy,
    side,
    type: "submit",
    id: id(),
    kind: "stop-limit",
    reference: bid ? initial.bid : initial.ask,
    stop: bid ? 98e6 : 101e6,
    limit: bid ? 97.5e6 : 101.5e6,
  };
  const waiting = apply(bid ? bought : blank(), order, initial, t);
  const trigger = bid ? book(700, 97, 98) : book(700, 101, 102);
  const eligible = (ms) =>
    bid ? book(ms, 98.5, 99.1) : book(ms, 99.75, 100.5);
  const active = roundTrip(match(waiting, trigger, t + 750));
  const o = active.orders[0];
  assert.equal(o.status, "triggered");
  const valid = eligible(900);
  const missingTrigger = roundTrip(active);
  delete missingTrigger.orders[0].triggeredAt;
  assert.equal(match(missingTrigger, valid, t + 950), missingTrigger);
  delete missingTrigger.orders[0].trigger;
  assert.match(
    skipReason(missingTrigger.orders[0], valid, active.fills, t + 950),
    /cancel and replace/,
  );
  assert.equal(match(missingTrigger, valid, t + 950), missingTrigger);
  assert.equal(
    apply(missingTrigger, { type: "cancel", id: o.id }).orders[0].status,
    "cancelled",
  );
  assert.match(skipReason(o, valid, active.fills, t + 950), /Eligible/);
  const done = match(active, valid, t + 950);
  const fill = roundTrip(done.fills.at(-1));
  assert.equal(fill.id, order.id);
  assert.deepEqual(fill.trigger, snapshot(trigger));
  assert.equal(fill.triggeredAt, t + 750);
  assert.equal(replayFill(fill).met, true);
  const receiptOrder = (f) =>
    Object.fromEntries(
      fillReceipt(portfolio([...active.fills, f]).rows.at(-1)).order,
    );
  assert.match(
    receiptOrder(fill)["Stop timing"],
    /200 ms after the trigger quote/,
  );
  for (const [ms, reason] of [
    [400, /predates/],
    [700, /Conflicting/],
  ]) {
    const delayed = eligible(ms);
    assert.match(skipReason(o, delayed, active.fills, t + 950), reason);
    assert.equal(match(active, delayed, t + 950), active);
    // An old saved fill with the same prices can still have impossible timing.
    const old = { ...fill, executed: snapshot(delayed), quotedAt: delayed.at };
    assert.equal(replayFill(old).met, false);
    const rows = portfolio([...active.fills, old]).rows;
    const receipt = fillReceipt(rows.at(-1), [], rows);
    assert.match(
      Object.fromEntries(receipt.order)["Timing mismatch"],
      ms === 400 ? /300 ms before the trigger quote/ : /Conflicting quote/,
    );
    assert.equal(
      Object.fromEntries(receipt.order)["Price and fee replay"],
      "Recorded values disagree",
    );
  }
  // The next valid observation may have occurred while the trigger was in transit.
  assert.equal(
    match(active, eligible(710), t + 950).orders[0].status,
    "filled",
  );
  assert.equal(match(active, valid, t + 749), active);
  const crossed = bid ? book(700, 98, 99) : book(700, 100, 101);
  const immediate = match(waiting, crossed, t + 750);
  assert.equal(immediate.orders[0].status, "filled");
  const same = immediate.fills.at(-1);
  assert.equal(replayFill(same).met, true);
  assert.match(
    receiptOrder(same)["Stop timing"],
    /One quote triggered and filled/,
  );
  const conflicting = same.trigger.slice();
  conflicting[bid ? 2 : 1] += 1;
  assert.equal(replayFill({ ...same, trigger: conflicting }).met, false);
  const thin = match(waiting, { ...crossed, sellSize: 1, buySize: 1 }, t + 750);
  assert.equal(thin.orders[0].status, "triggered");
  assert.equal(match(thin, crossed, t + 751), thin);
  assert.match(
    skipReason(thin.orders[0], crossed, thin.fills, t + 751),
    /newer/,
  );
  assert.equal(replayFill({ ...same, at: t + 751 }).met, false);
  assert.equal(match(thin, valid, t + 950).orders[0].status, "filled");
}

// A failed response can arrive after a note changes, after a pending order
// fills, or after the reviewed price expires. Check intent without execution.
assert.equal(apply(bought, buy, null, t + 60_000), bought);
const legacy = roundTrip(bought);
delete legacy.fills[0].reference;
assert.ok(reflected(legacy, buy));
delete legacy.fills[0].reviewed;
assert.equal(retryStatus(legacy, buy), "conflict");
const annotated = apply(bought, {
  type: "note",
  id: buy.id,
  note: "Read later",
});
assert.ok(reflected(annotated, { ...buy, thesis: "   " }));
for (const edit of [
  { type: "submit" },
  { units: 2e6 },
  { side: "sell" },
  { reviewed: [t + 1, initial.bid, initial.ask] },
  { reviewed: undefined },
  { reference: initial.ask - 1 },
  { symbol: "ETH" },
]) {
  const changed = { ...buy, ...edit };
  assert.throws(() => apply(annotated, changed, null), /different request/);
  assert.equal(reflected(annotated, changed), false);
}
assert.equal(retryStatus(apply(bought, { type: "reset" }), buy), "new");

// Each submission retains the latest 99 closed orders plus all open orders.
// The first unfilled key rolls off, while the first filled key still has proof.
const first = {
  ...buy,
  type: "submit",
  id: id(),
  kind: "limit",
  limit: 100e6,
  stop: 0,
};
const cancelled = { ...first, id: id() };
let state = match(apply(blank(), first, initial, t), initial, t);
for (let n = 0; n < 101; n++) {
  const action = n === 0 ? cancelled : { ...first, id: id() };
  state = apply(state, action, initial, t);
  state = apply(state, { type: "cancel", id: action.id }, null, t);
  if (n === 99) assert.equal(apply(state, cancelled, null, t), state);
}
state = roundTrip(state);
assert.equal(state.orders.length, 100);
assert.equal(retryStatus(state, cancelled), "new");
assert.equal(
  state.orders.some((o) => o.id === first.id),
  false,
);
assert.equal(apply(state, first, null, t), state);
assert.ok(reflected(state, first));
assert.equal(
  retryStatus(state, { ...first, limit: first.limit + 1 }),
  "conflict",
);
assert.equal(state.fills.length, 1);
console.log(
  "Verified stop event order, same-book fills, delayed quotes, retry intent and history retention.",
);
