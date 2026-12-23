import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import {
  account,
  freeShares,
  totals,
  quote,
  submit,
  cancel,
  replace,
  reserved,
  buyingPower,
  iex,
  expire,
  replay,
} from "../public/terminal/engine.mjs";
import { session } from "../public/terminal/session.mjs";
import { decode, stream } from "../public/terminal/depth.mjs";
import { ledger, sweep } from "../public/terminal/holdings.mjs";
import { stream as iexFeed } from "../public/terminal/feed.mjs";
const time = Date.parse("2026-12-24T14:30:00Z");
const tick = (i, ask = 15000, asks = 100) => ({
  time: time + i,
  key: String(time + i),
  symbol: "A",
  ask,
  bid: ask - 1,
  bids: 100,
  asks,
});
const buy = {
  symbol: "A",
  side: "buy",
  kind: "limit",
  qty: 50,
  trigger: 15000,
};
{
  const a = account("A");
  quote(a, tick(0));
  const o = submit(a, buy, time);
  assert.equal(buyingPower(a), 250000);
  assert.throws(() => submit(a, buy, time), /cash/);
  assert.throws(() => replace(a, o.id, 50, 100, 15000, time), /cash/);
  assert.equal(o.status, "open");
  quote(a, tick(1, 14000, 5));
  assert.equal(reserved(a), 675000);
  assert.throws(() => replace(a, o.id, 50, 1, 12000, time + 1), /changed/);
  const edit = replace(a, o.id, 45, 25, 12000, time + 1);
  assert.equal(edit.replaces, o.id);
  assert.equal(reserved(a), 300000);
  cancel(a, edit.id);
  assert.equal(buyingPower(a), 930000);
  assert.equal(a.positions.A.qty, 5);
  const d = submit(a, { ...buy, tif: "day", expires: time + 4 }, time + 2);
  quote(a, tick(4));
  assert.equal(d.status, "expired");
  assert.equal(expire(a, time + 5), false);
  assert.equal(reserved(a), 0);
  assert.throws(() => submit(a, { ...buy, tif: "day", expires: time }, time));
  const b = account("gap");
  quote(b, tick(0));
  const m = submit(b, { ...buy, kind: "market" }, time);
  submit(b, { ...buy, qty: 25, trigger: 10000 }, time);
  quote(b, tick(1, 30000, 1));
  assert.equal(m.reason, "funding gap");
  assert.equal(reserved(b), 250000);
  assert.equal(b.cash, 970000);
  const events = [
    { type: "quote", q: tick(0) },
    { type: "order", ticket: buy, time },
    { type: "replace", id: 1, left: 50, qty: 1, trigger: 15000, time },
    { type: "quote", q: tick(1) },
  ];
  assert.equal(replay("demo", events).fills[0].qty, 1);
  assert.equal(
    replay("demo", [
      events[0],
      ...Array(2).fill({ ...events[1], legacy: true }),
    ]).orders.length,
    2,
  );
}
assert.equal(session(time).expires, Date.parse("2026-12-24T18:00Z"));
assert.equal(
  session(Date.parse("2027-07-06T13:30Z")).expires,
  Date.parse("2027-07-06T20:00Z"),
);
for (const t of [
  "2026-12-24T18:00Z",
  "2026-12-25T15:00Z",
  "2026-12-26T15:00Z",
  "2027-07-05T14:00Z",
  "2028-07-03T17:00Z",
  "2029-02-02T15:00Z",
])
  assert.equal(session(Date.parse(t)).open, false);
const m = {
  S: "A",
  T: "q",
  t: "2026-12-24T09:30:00.123456789-05:00",
  bp: 15.005,
  ap: 15.007,
  bs: 2,
  as: 1,
};
assert.deepEqual(
  [
    iex(m, time).bid,
    iex(m, time).ask,
    iex(m, time).asks,
    iex(m, time).key.slice(-9),
  ],
  [1500, 1501, 1, "123456789"],
);
for (const invalid of [
  { as: 0 },
  { bp: NaN },
  { bs: 1.1 },
  { ap: 14 },
  { ap: Infinity },
  { t: "bad" },
])
  assert.equal(iex({ ...m, ...invalid }, time), undefined);
const sockets = [];
class Socket {
  sent = [];
  constructor() {
    sockets.push(this);
  }
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    this.onclose?.();
  }
  emit(x) {
    this.onmessage({ data: JSON.stringify([x]) });
  }
}
const seen = [],
  symbols = ["A"],
  stop = iexFeed(
    "PK123456789",
    "x".repeat(16),
    symbols,
    (x) => seen.push(x),
    () => {},
    Socket,
  );
const current = { ...m, t: new Date().toISOString() };
sockets.at(-1).emit(current);
assert.equal(seen.length, 0);
sockets.at(-1).emit({ T: "success", msg: "authenticated" });
sockets.at(-1).emit(current);
sockets.at(-1).emit(current);
sockets.at(-1).emit({ ...current, bs: 0 });
assert.equal(seen.length, 2);
assert(seen[1].invalid);
symbols[0] = "B";
stop.sync();
assert.deepEqual(
  sockets.at(-1).sent.map((x) => x.action),
  ["subscribe", "unsubscribe", "subscribe"],
);
sockets.at(-1).emit(current);
stop();
assert.equal(seen.length, 2);
console.log(
  "Buying power, gap protection, atomic edits, DAY close, DST, IEX validity and subscription changes passed",
);
const s = "BTC/USD";
const snapshot =
  '{"channel":"book","type":"snapshot","data":[{"symbol":"BTC/USD","asks":[{"price":100.0,"qty":0.50000000},{"price":101.0,"qty":1.00000000}],"bids":[{"price":99.0,"qty":1.00000000}],"checksum":' +
  crc32("1000500000001010100000000990100000000") +
  "}]}";
const book = decode(snapshot, s, null, time);
assert.throws(() =>
  decode(snapshot.replace("0.50000000", "0.5"), s, null, time),
);
const delta =
  '{"channel":"book","type":"update","data":[{"symbol":"BTC/USD","timestamp":"2026-12-24T14:30:00Z","asks":[{"price":100.0,"qty":0.00000000}],"checksum":' +
  crc32("1010100000000990100000000") +
  "}]}";
assert.equal(decode(delta, s, book, time).q.ask, 101000000);
assert.throws(() => decode(delta, s, null, time));
assert.throws(() => decode(delta, s, book, time + 5100));
assert.throws(() => decode(snapshot, s.replace("BTC", "ETH"), null, time));
assert.throws(() => decode(snapshot.replace("99.0", "110.0"), s, null, time));
const depth = book.asks.map(([p, q]) => [p, q]),
  order = { q: book.q, buy: true, amount: 10050, at: time, depth };
const fill = ledger([order]).rows[0];
assert.deepEqual(
  [fill.qty, fill.total, fill.levels, fill.price],
  [100000000n, 10050, 2, 100500000],
);
const sell = {
  ...order,
  buy: false,
  amount: 0,
  depth: [[99000000, 100000000]],
};
assert.equal(ledger([order, sell]).cash, 999850);
for (const invalid of [
  { at: time + 5001 },
  { depth: depth.slice().reverse() },
  { depth: [] },
  { amount: 15101 },
  { depth: [depth[0], depth[0]] },
])
  assert.throws(() => ledger([{ ...order, ...invalid }]));
for (let i = 1; i <= 15100; i++)
  assert.equal(sweep(book.q, true, i, 0n, depth).total, i);
const abort = new AbortController(),
  frames = [];
stream(s, abort.signal, (msg, b) => frames.push(b), Socket);
sockets.at(-1).onopen();
assert.equal(sockets.at(-1).sent[0].params.depth, 10);
sockets.at(-1).onmessage({ data: snapshot });
await new Promise((r) => setTimeout(r, 210));
assert(frames.at(-1));
sockets.at(-1).onmessage({ data: '{"channel":"heartbeat"}' });
sockets.at(-1).onmessage({ data: snapshot.replace("0.50000000", "0.5") });
assert.equal(frames.at(-1), null);
abort.abort();
console.log(
  "Live depth CRC, snapshot recovery, stale/oversize rejection, exits and 15,100 depth amounts passed",
);
// Reproducible mixed-symbol orders, gaps, duplicate quotes, expiry and partial exits.
let seed = 61387;
const pick = (max) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed * max) / 4294967296);
};
let accepted = 0,
  declined = 0,
  fills = 0,
  edited = 0,
  checks = 0;
for (let run = 0; run < 50; run++) {
  const a = account("stress"),
    syms = ["A", "B", "C"];
  let now = 1700000000000;
  function next(symbol) {
    now++;
    const ask = 200 + pick(10000);
    const q = {
      symbol,
      time: now,
      key: String(now),
      ask,
      bid: ask - 1,
      asks: 1 + pick(60),
      bids: 1 + pick(60),
    };
    const start = a.fills.length;
    assert(quote(a, q));
    assert(!quote(a, q));
    const filled = a.fills.slice(start);
    for (const side of ["buy", "sell"]) {
      assert(
        filled
          .filter((f) => f.side === side)
          .reduce((sum, f) => sum + f.qty, 0) <=
          (side === "buy" ? q.asks : q.bids),
      );
    }
  }
  syms.forEach(next);
  for (let i = 0; i < 1000; i++) {
    const symbol = syms[pick(3)];
    const flag = pick(10);
    try {
      if (flag < 5) next(symbol);
      else if (flag < 8) {
        const kind = ["limit", "market", "stop", "stop-limit"][pick(4)],
          side = pick(2) ? "buy" : "sell",
          trigger = 200 + pick(11000);
        const tif = pick(2) ? "day" : "gtc";
        submit(
          a,
          {
            kind,
            side,
            symbol,
            trigger,
            limit: trigger + 50,
            qty: 1 + pick(200),
            exits:
              side === "buy" && pick(4) === 0
                ? { target: 13000, stop: 100 }
                : null,
            tif,
            expires: now + 10,
            fee: pick(11),
            slip: pick(10),
          },
          now,
        );
        accepted++;
      } else {
        const open = a.orders.filter((o) => o.status === "open"),
          o = open[pick(open.length)];
        if (o && flag === 8) cancel(a, o.id);
        else if (o?.kind === "limit" && !o.peer) {
          replace(a, o.id, o.left, 1 + pick(101), 200 + pick(10001), now);
          edited++;
        }
      }
    } catch (e) {
      if (!/Insufficient|Buy stops|above the entry/.test(e.message)) throw e;
      declined++;
    }
    expire(a, now);
    assert(a.cash >= reserved(a));
    for (const sym of syms) assert(freeShares(a, sym) >= 0);
    const x = totals(a);
    assert.equal(a.opening + a.realized + x.open, x.equity);
    checks++;
  }
  fills += a.fills.length;
}
console.log({ accepted, declined, edited, fills, checks });
