import assert from "node:assert/strict";
import { sweep, watchStatus } from "../worker/watch.js";
import { blank, quote, apply } from "../public/myfinance/ledger.mjs";
export async function watchTests(db) {
  const env = {
    DB: {
      prepare: (sql) => ({
        bind: (...p) => ({
          first: () => db.prepare(sql).get(...p),
          run: () => db.prepare(sql).run(...p),
          all: () => ({ results: db.prepare(sql).all(...p) }),
        }),
      }),
    },
  };
  let t = Date.now(),
    calls = 0;
  const book = async () => {
    calls++;
    return quote("BTC", "Hyperliquid", t, 95, 96, 3, 3);
  };
  const order = {
    type: "submit",
    symbol: "BTC",
    side: "buy",
    units: 1e6,
    source: "Hyperliquid",
    kind: "limit",
    limit: 98e6,
    stop: 0,
    id: crypto.randomUUID(),
  };
  const s = apply(
    blank(),
    order,
    quote("BTC", "Hyperliquid", t, 99, 100, 3, 3),
    t,
  );
  const add = (id) =>
    db
      .prepare(
        "INSERT INTO practice_accounts(owner,revision,state,next_check) VALUES(?,'r',?,?)",
      )
      .run(id, JSON.stringify(s), t);
  const read = (id) =>
    JSON.parse(
      db.prepare("SELECT state FROM practice_accounts WHERE owner=?").get(id)
        .state,
    );
  const run = (fn = book) => sweep(env, fn, () => t);
  add("first");
  add("second");
  await Promise.all([run(), run()]);
  assert.equal(calls, 1);
  assert.equal(read("first").fills.length, 1);
  assert.equal(read("second").orders[0].status, "filled");
  t += 61000;
  add("cancel");
  await run(async () => {
    db.prepare(
      "UPDATE practice_accounts SET state=?,revision='cancelled',next_check=0 WHERE owner='cancel'",
    ).run(JSON.stringify(apply(s, { type: "cancel", id: order.id })));
    return book();
  });
  assert.equal(read("cancel").orders[0].status, "cancelled");
  t += 61000;
  add("waiting");
  const down = () => {
    throw Error();
  };
  await run(down);
  t += 61000;
  await run(down);
  assert.equal(read("waiting").fills.length, 0);
  assert.equal((await watchStatus(env)).status, "degraded");
  t += 61000;
  await run();
  assert.equal((await watchStatus(env)).recovered, t);
  assert.equal(read("waiting").fills.length, 1);
  t += 86400000;
  add("old");
  await run(down);
  assert.equal(read("old").orders[0].status, "expired");
  assert.equal(read("first").fills.length, 1);
  console.log(
    "Checked autonomous fills, lease contention, shared quotes, cancel races, outages, recovery and expiry.",
  );
}
