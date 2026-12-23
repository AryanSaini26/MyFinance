import { buildSync } from "esbuild";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
fs.mkdirSync("work", { recursive: true });
buildSync({
  stdin: {
    contents:
      'export * from "./lib/alpaca-direct";export * from "./lib/planning";',
    resolveDir: process.cwd(),
  },
  platform: "node",
  bundle: true,
  outfile: "work/direct.cjs",
});
const { verify, direct, listen, accepts, creditScenario, ontario } =
  createRequire(import.meta.url)("../work/direct.cjs");
const pair = { id: "PK" + "A".repeat(18), secret: "b".repeat(40) };
const signal = new AbortController().signal;
let calls = [];
global.fetch = async (url, options) => {
  const u = new URL(url);
  calls.push(u);
  assert.equal(options.credentials, "omit");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.equal(options.method, "GET");
  assert.equal(options.headers["APCA-API-SECRET-KEY"], pair.secret);
  assert(!url.includes(pair.secret) && !url.includes(pair.id));
  if (u.hostname === "paper-api.alpaca.markets") {
    assert.equal(u.pathname, "/v2/clock");
    return Response.json({ is_open: false });
  }
  assert.equal(u.hostname, "data.alpaca.markets");
  if (u.pathname.includes("options")) {
    assert.equal(u.searchParams.get("feed"), "indicative");
    const next = u.searchParams.get("page_token");
    return Response.json({
      snapshots: {
        [next ? "AAPL270115P00320000" : "AAPL270115C00320000"]: {
          latestQuote: { t: "2026-12-18T20:59:00Z", bp: 4, ap: 5 },
        },
      },
      next_page_token: next ? null : "page+2",
    });
  }
  assert.equal(u.searchParams.get("feed"), "iex");
  if (u.pathname.endsWith("snapshot"))
    return Response.json({
      latestTrade: { t: "2026-12-18T20:59:00Z", p: 320 },
    });
  return Response.json({
    bars: [{ t: "2026-12-17T08:00:00Z", o: 319, c: 321, v: 12000 }],
  });
};
assert.equal(accepts({ ...pair, id: "AK" + "X".repeat(18) }), false);
assert.equal(await verify(pair, signal), false);
const q = await direct(pair, "AAPL", signal);
assert.equal(q.price, 320);
assert.equal(q.options.length, 2);
assert.equal(q.stock.length, 1);
assert.equal(calls.length, 6);
assert(!JSON.stringify(q).includes(pair.secret));
await assert.rejects(() => direct(pair, "AAPL/invalid", signal));
for (const status of [401, 403, 429, 500]) {
  global.fetch = async () => new Response(pair.secret, { status });
  await assert.rejects(
    () => verify(pair, signal),
    (error) => !String(error).includes(pair.secret),
  );
}
const sockets = [];
let sent = [],
  ticks = [];
global.WebSocket = class {
  constructor(url) {
    assert.equal(url, "wss://stream.data.alpaca.markets/v2/iex");
    sockets.push(this);
  }
  send(data) {
    sent.push(JSON.parse(data));
  }
  close() {
    this.onclose();
  }
};
const stop = listen(
  pair,
  "AAPL",
  () => {},
  (t) => ticks.push(t),
);
const give = (event) =>
  sockets.at(-1).onmessage({ data: JSON.stringify([event]) });
give({ T: "t", S: "AAPL", p: 500, t: new Date().toISOString() });
give({ T: "success", msg: "connected" });
give({ T: "success", msg: "authenticated" });
give({ T: "subscription", trades: ["AAPL"] });
assert.equal(sent[0].action, "auth");
assert.deepEqual(sent[1], { action: "subscribe", trades: ["AAPL"] });
const event = { T: "t", S: "AAPL", p: 321, t: new Date().toISOString() };
give({ ...event, S: "MSFT" });
give({ ...event, t: new Date(Date.now() - 30000).toISOString() });
give({ ...event, t: new Date(Date.now() + 10000).toISOString() });
give(event);
stop();
give(event);
assert.equal(ticks.length, 1);
assert.equal(ticks[0].price, 321);
assert.equal(creditScenario(0, 100, true, 0, 0).incomeTax, 0);
assert.equal(creditScenario(64000, 2000, true, 0, 0).tuitionSaving, 280);
assert.equal(creditScenario(35000, 0, true, 90000, 0).lowIncome, 0);
assert.equal(creditScenario(53000, 0, true, 0, 0).lowIncome, 0);
assert.equal(
  creditScenario(30000, 0, true, 0, 0).incomeTax,
  ontario(30000).federal + ontario(30000).health,
);
assert.equal(
  creditScenario(88000, 0, false, 0, 100).balance,
  Math.round((100 - ontario(88000).federal - ontario(88000).provincial) * 100) /
    100,
);
for (const cut of [
  3500, 12989, 16452, 20000, 25000, 32500, 36000, 48000, 50000, 53891, 58523,
  68900, 72000, 74600, 85000, 107785, 117045, 150000, 181440, 200000, 220000,
  258482,
]) {
  for (const x of [cut - 1, cut, cut + 1]) {
    const a = creditScenario(x, 9000, true, 0, 0);
    assert(a.incomeTax >= ontario(x).health - 0.01);
    assert(a.lowIncome >= 0 && a.lowIncome <= 875);
    assert(a.tuitionSaving <= ontario(x).federal);
  }
}
console.log(
  "Mock paper connection, IEX stream, pagination, credential guards, annual tax reconciliation and 69 threshold checks passed",
);
