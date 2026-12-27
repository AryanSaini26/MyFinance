// No browser or network required. Quote timestamps and deadlines are controlled.
import assert from "node:assert/strict";
import { DAY, retention, observe, crossed, targetPrice, encodeWatch, decodeWatch } from "../public/myfinance/watch-rules.mjs";

const now = 1800000000000;
const raw = {symbol: "ETH", source: "Kraken", bid: 99999999, ask: 100000000, at: now - 100};
const before = observe(raw, "ETH", now);
const touch = observe({...raw, ask: 100000001, at: now}, "ETH", now);
const after = {...touch, mid: 100000001, at: now + 1};
const up = {symbol: "ETH", source: "Kraken", direction: "above", target: 100000000, until: now + DAY};
const down = {...up, direction: "below"};
assert.equal(before.mid, 99999999.5);
assert.equal(crossed(up, before, touch, now), true);
assert.equal(crossed(up, touch, after, now), false);
assert.equal(crossed(down, before, touch, now), false);
assert.equal(crossed(down, {...after, at: now - 1}, touch, now), true);
for (const data of [
  {bid: 0}, {bid: 100000000}, {ask: NaN}, {at: now + 3001}, {at: now - 12001},
  {source: "unknown"}, {source: "trade[XYZ]"}, {symbol: "BTC"},
]) assert.equal(observe({...raw, ...data}, "ETH", now), null);
for (const bad of [
  null, {...touch, source: "Hyperliquid"}, {...touch, symbol: "SOL"},
  {...touch, at: before.at}, {...touch, at: before.at - 1}, {...touch, at: now - 12001},
]) assert.equal(crossed(up, before, bad, now), false);
assert.equal(crossed(up, null, touch, now), false);
assert.equal(crossed({...up, until: now}, before, touch, now), false);
assert.equal(crossed(up, {...before, at: now - 12001}, touch, now), false);
for (const s of ["-1", "1e4", "0", "0.0000001", "Infinity", "10000000.000001", "1,000"])
  assert.equal(targetPrice(s), null);
assert.equal(targetPrice("0.000001"), 1);
assert.equal(targetPrice(" 123.450002 "), 123450002);
assert.equal(targetPrice("10000000"), 1e13);

const data = {until: now + retention, pins: new Set(["ETH", "SOL"]), watching: true, alerts: [up]};
const serialized = encodeWatch({...data, user: "private", message: "quote", order: "secret"});
assert.deepEqual(decodeWatch(serialized, now), data);
assert.doesNotMatch(serialized, /private|quote|secret/);
assert.equal(decodeWatch(serialized, now + retention), null);
assert.deepEqual(decodeWatch(serialized, now + DAY).alerts, []);
const record = JSON.parse(serialized);
for (const input of [null, "{", "[]", JSON.stringify({...record, version: 2}),
  JSON.stringify({...record, until: now + retention + 1})])
  assert.equal(decodeWatch(input, now), null);
const invalid = JSON.stringify({...record, pins: ["constructor", "ETH", "<html>", ["SOL"], "SOL"],
  alerts: [null, {...up, symbol: "MSFT"}, {...up, target: 0}, {...up, source: "fake"},
    {...up, direction: "bad"}, {...up, until: now + 8 * DAY}, up, up]});
assert.deepEqual(decodeWatch(invalid, now), data);
console.log("Watch rules passed · fresh midpoint crossings, exact targets, venues, expiry and storage validation");
