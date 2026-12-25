import assert from "node:assert/strict";
import { marketRoute } from "../worker/chart-edge.js";

const original = { now: Date.now, fetch: globalThis.fetch };
let at = Date.UTC(2026, 11, 25, 12, 0, 10),
  offline = false,
  calls = 0,
  shift = 0;
async function get(path, method = "GET") {
  return marketRoute(
    new Request("https://example.org/api/markets/" + path + "?trial=" + at, {
      method,
      headers: { Cookie: "mock=example" },
    }),
    path,
  );
}
try {
  Date.now = () => at;

  globalThis.fetch = async (url, options) => {
    calls++;
    if (offline) throw Error("offline");
    const { req, type } = JSON.parse(options.body);
    assert.equal(type, "candleSnapshot");
    const { coin: s, interval: i, startTime } = req;
    const [step, count] = {
      "15m": [900000, 96],
      "1h": [3600000, 168],
      "4h": [14400000, 180],
    }[i];
    return Response.json(
      Array.from({ length: count }, (_, index) => ({
        s,
        i,
        t: startTime + index * step + shift,
        c: "100",
        o: "93",
        l: "91",
        h: "101",
        v: "50",
      })),
    );
  };
  for (const path of ["BTC/1D", "ETH/1W", "AAPL/1M"]) {
    const r = await get(path);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("X-Chart-Cache"), "miss");
  }
  assert.equal(calls, 3);
  // A clock correction must not make a future observation look fresh.
  at -= 1000;
  offline = true;
  assert.equal((await get("BTC/1D")).status, 503);
  const afterRollback = calls;
  assert.ok(afterRollback > 3);
  at += 61000;
  offline = true;
  for (const path of ["BTC/1D", "ETH/1W", "AAPL/1M"]) {
    const r = await get(path);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("X-Chart-Cache"), "hit");
    assert.equal((await r.json()).points.at(-1)[0], Date.UTC(2026, 11, 25, 12));
  }
  assert.equal(calls, afterRollback);
  // No stale quote or cross-asset substitution during a feed outage.
  for (const path of ["BTC/book", "SOL/1D"]) {
    const r = await get(path);
    assert.equal(r.status, 503);
    assert.equal(r.headers.get("Cache-Control"), "no-store");
  }
  assert.equal((await get("BTC/1D", "POST")).status, 404);
  assert.equal((await get("BTC/1D/extra")).status, 404);
  // An incomplete series must not populate the cache.
  offline = false;
  shift = 1000;
  assert.equal((await get("LINK/1D")).status, 503);
  shift = 0;
  assert.equal((await get("LINK/1D")).headers.get("X-Chart-Cache"), "miss");
  offline = true;

  at = Date.UTC(2026, 11, 25, 12, 14, 58);
  assert.match(
    (await get("BTC/1D")).headers.get("Cache-Control"),
    /max-age=2,/,
  );
  at += 2000;
  assert.equal((await get("BTC/1D")).status, 503);
  offline = false;
  const refreshed = await get("BTC/1D");
  assert.equal((await refreshed.json()).points.at(-1)[0], at);
  // Periods longer than 15 minutes also refresh after 15 minutes.
  offline = true;
  assert.equal((await get("ETH/1W")).headers.get("X-Chart-Cache"), "hit");
  at += 10000;
  assert.equal((await get("ETH/1W")).status, 503);
  offline = false;
  const fresh = await get("ETH/1W");
  assert.equal(fresh.headers.get("X-Chart-Cache"), "miss");
  assert.equal(fresh.headers.has("Set-Cookie"), false);
  assert.match(fresh.headers.get("Cache-Control"), /max-age=900,/);
  console.log(
    "Chart cache passed across three periods, upstream outage, invalid data, new close, maximum age and live quote isolation.",
  );
} finally {
  Date.now = original.now;
  globalThis.fetch = original.fetch;
}
