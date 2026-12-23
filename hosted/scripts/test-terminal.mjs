import assert from "node:assert/strict";
import {
  account,
  quote,
  submit,
  cancel,
  iex,
  replay,
  totals,
  reduce,
} from "../public/terminal/engine.mjs";
import { stream } from "../public/terminal/feed.mjs";
const q = (i, ask = 1000, asks = 3) => ({
  symbol: "S",
  bid: ask - 1,
  ask,
  asks,
  bids: 8,
  key: String(1000000000 + i),
  time: 1000000000 + i,
});
const order = (kind = "market", side = "buy", trigger = 0) => ({
  symbol: "S",
  side,
  kind,
  qty: 10,
  trigger,
});
const a = account("test");
quote(a, q(1));
assert.throws(() => submit(a, order("market", "sell"), 1));
submit(a, order("limit", "buy", 1000), 1);
quote(a, q(2, 1001));
assert.equal(a.cash, a.opening);
quote(a, q(3));
assert(!quote(a, q(3)));
assert(!quote(a, q(2)));
assert.equal(a.positions.S.qty, 3);
cancel(a, 1);
quote(a, q(4));
assert.equal(a.positions.S.qty, 3);
submit(a, { ...order("stop", "sell", 970), qty: 3 }, 1);
quote(a, q(5, 980));
assert.equal(a.positions.S.qty, 3);
quote(a, q(6, 901));
assert.equal(a.realized, -300);
assert.equal(a.cash, a.opening - 300);
const b = account("B");
quote(b, q(0));
submit(b, order(), 1);
submit(b, order(), 1);
quote(b, q(1, 1000, 12));
assert.deepEqual(
  b.orders.map((o) => o.left),
  [0, 8],
);
assert.equal(a.positions.S.qty, 0);
const m = {
  T: "q",
  S: "S",
  t: "2026-12-23T14:30:00.123456789Z",
  bp: 12.34,
  ap: 12.35,
  bs: 3,
  as: 5,
};
const now = Date.parse(m.t);
assert.equal(iex(m, now).key.slice(-9), "123456789");
assert.equal(iex(m, now).asks, 500);
assert.equal(iex(m, now + 15001), undefined);
let socket;
class Fake {
  constructor(url) {
    socket = this;
    assert.equal(url, "wss://stream.data.alpaca.markets/v2/iex");
  }
  sent = [];
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  emit(m) {
    this.onmessage({ data: JSON.stringify([m]) });
  }
  close() {
    this.onclose();
  }
}
let received = 0;
const end = stream(
  "PK" + "x".repeat(10),
  "x".repeat(16),
  ["S"],
  () => received++,
  () => {},
  Fake,
);
socket.emit({ T: "success", msg: "connected" });
socket.emit({ T: "success", msg: "authenticated" });
socket.emit({ T: "subscription" });
socket.emit({ ...m, t: new Date().toISOString() });
assert.deepEqual(
  socket.sent.map((x) => x.action),
  ["auth", "subscribe"],
);
end();
socket.emit({ ...m, t: new Date().toISOString() });
assert.equal(received, 1);
console.log(
  "Limit, stop, FIFO, cancellation, account isolation, stale quotes and mocked IEX handshake passed",
);
if (process.argv.includes("--bench")) {
  const events = [],
    ledger = account("bench");
  let balance = 1000000,
    units = 0,
    duplicates = 0;
  const take = (e) => {
    events.push(e);
    return reduce(ledger, e);
  };
  const start = performance.now();
  for (let i = 0; i < 100000; i++) {
    const ask = 1000 + (i % 117);
    const e = { type: "quote", q: q(i, ask, 10) };
    assert(take(e));
    if (i % 5 === 0) {
      assert.equal(take(e), false);
      duplicates++;
    }
    if (i % 100 === 0 || i % 100 === 50) {
      const side = i % 100 === 0 ? "buy" : "sell";
      take({ type: "order", ticket: order("market", side), time: e.q.time });
    } else if (i % 100 === 1) {
      balance -= ask * 10;
      units += 10;
    } else if (i % 100 === 51 || i % 100 === 52) {
      const amount = i % 100 === 51 ? 8 : 2;
      balance += (ask - 1) * amount;
      units -= amount;
    }
    assert.equal(ledger.cash, balance);
    assert.equal(ledger.positions.S?.qty || 0, units);
  }
  const elapsed = performance.now() - start;
  assert.deepEqual(replay("bench", events), ledger);
  assert.equal(new Set(ledger.fills.map((f) => f.id)).size, 3000);
  assert.equal(totals(ledger).equity, balance);
  console.log(
    JSON.stringify({
      quotes: 100000,
      duplicates,
      fills: ledger.fills.length,
      endingCashCents: balance,
      elapsedMs: Math.round(elapsed),
      replay: "identical",
    }),
  );
}
