import assert from "node:assert/strict";
import { health, measure } from "../worker/health.js";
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
  // The order tests share this in-memory fixture and leave monitor rows behind.
  db.exec("SAVEPOINT histogram; DELETE FROM practice_health");
  const probe = () => health(new Request("https://example.org/api/practice-health"), env);
  const empty = await (await probe()).json();
  assert.deepEqual(empty.sampling,{longestMinutes:1425,trailingMinutes:1425,lastCompleteStart:null,partial:0,failed:0});
  assert.equal(empty.replayOK, true);
  assert.equal(empty.routes.length, 0);
  const writes = [];
  const reply = await measure("account", () => new Response("ok"), env, {
    waitUntil: (p) => writes.push(p),
  });
  await Promise.all(writes);
  assert.equal(reply.status, 200);
  const live = await (await probe()).json();
  assert.equal(live.routes.length, 1);
  assert.equal(live.routes[0].samples, 1);
  assert.equal(live.routes[0].requests, 1);
  const bucket = Math.floor(Date.now() / 900000);
  const seed = db.prepare("INSERT INTO practice_health VALUES (?,?,?,0,0,0)");
  seed.run(bucket, "books", 24); // Four requests predate the histogram.
  seed.run(bucket, "ms:books:1", 19);
  seed.run(bucket, "ms:books:10", 1);
  seed.run(bucket - 97, "ms:books:10", 4);
  const books = (await (await probe()).json()).routes.find((r) => r.route === "books");
  assert.equal(books.p95UpperMs, 50);
  assert.equal(books.samples, 20);
  assert.equal(books.requests, 24);
  seed.run(bucket, "markets", 1);
  seed.run(bucket, "ms:markets:10", 1);
  const market = (await (await probe()).json()).routes.find((r) => r.route === "markets");
  assert.equal(market.p95UpperMs, null);
  assert.equal(market.samples, 1);
  assert.equal(live.coverage, 0);
  for (const name of ["smoke_books","smoke_markets","smoke_history"]) seed.run(bucket, name, 1);
  seed.run(bucket-1,"smoke_books",1);
  await measure("markets", () => new Response("ok", {headers: {"X-Market-Recovery":"timeout","X-Market-Primary":"raw-message"}}),env,{waitUntil: p => writes.push(p)});
  await Promise.all(writes);
  const after = await (await probe()).json();
  assert.equal(after.coverage,1);
  assert.deepEqual(after.intervals, [...Array(94).fill(0),1,2]);
  db.prepare("UPDATE practice_health SET failures=1 WHERE route='smoke_books'").run();
  const bad = await (await probe()).json();
  assert.equal(bad.coverage,1);
  assert.deepEqual(bad.intervals.slice(-2),[3,3]);
  assert.deepEqual(bad.sampling,{longestMinutes:1410,trailingMinutes:0,lastCompleteStart:null,partial:1,failed:1});
  for(const name of ["smoke_books","smoke_markets","smoke_history"]) seed.run(bucket-4,name,1);
  db.prepare("DELETE FROM practice_health WHERE bucket=?").run(bucket-1);
  const gaps = (await (await probe()).json()).sampling;
  assert.deepEqual(gaps,{longestMinutes:1365,trailingMinutes:45,lastCompleteStart:(bucket-4)*900000,partial:0,failed:0});
  assert.deepEqual(after.diagnostics,[{route:"markets",cause:"timeout",outcome:"recovered",count:1}]);
  assert.equal(after.routes.filter(r=>r.route.startsWith("diag")).length,0);
  db.exec("ROLLBACK TO histogram; RELEASE histogram");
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
