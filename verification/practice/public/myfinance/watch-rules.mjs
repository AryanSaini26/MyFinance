// Alerts observe the same book as the open ticket. Candles, other markets and
// last session's prices are never observations. Values are USD micro-units.
import { fresh, isStock, names, venues } from "./ledger.mjs";

export const DAY = 86400000;
export const retention = 30 * DAY;
const market = (s, source) => typeof s === "string" && Object.hasOwn(names, s) &&
  venues.includes(source) && isStock(s) === (source === venues[2]);
const price = n => Number.isSafeInteger(n) && n > 0 && n <= 1e13;

export function targetPrice(input) {
  const match = /^(\d{1,8})(?:\.(\d{1,6}))?$/.exec(input.trim());
  if (!match) return null;
  const value = Number(match[1]) * 1e6 + Number((match[2] || "").padEnd(6, "0"));
  return price(value) ? value : null;
}

export function observe(q, symbol, now) {
  if (!q || q.symbol !== symbol || !market(symbol, q.source) ||
      !Number.isSafeInteger(q.at) || !fresh(q, now) ||
      !price(q.ask) || !price(q.bid) || q.ask <= q.bid) return null;
  // Half a micro-dollar is exact in binary. Keep the half for equality checks.
  return {symbol, source: q.source, at: q.at, mid: (q.bid + q.ask) / 2};
}

export function crossed(rule, previous, next, now) {
  if (!rule || now >= rule.until || !fresh(previous, now) || !fresh(next, now) ||
      previous.at >= next.at || next.at - previous.at > 12000 ||
      previous.symbol !== rule.symbol || next.symbol !== rule.symbol ||
      previous.source !== rule.source || next.source !== rule.source) return false;
  return rule.direction === "above"
    ? previous.mid < rule.target && next.mid >= rule.target
    : rule.direction === "below" && previous.mid > rule.target && next.mid <= rule.target;
}

// Only this narrow schema may leave memory. No quote, identity, ticket or
// notification history is serialized. Treat all browser data as untrusted.
export function encodeWatch(state) {
  return JSON.stringify({
    version: 1, until: state.until, pins: [...state.pins], watching: !!state.watching,
    alerts: state.alerts.map(({symbol, source, direction, target, until}) =>
      ({symbol, source, direction, target, until})),
  });
}

export function decodeWatch(raw, now) {
  if (!raw || raw.length > 4096) return null;
  let record;
  try { record = JSON.parse(raw); } catch { return null; }
  if (!record || record.version !== 1 || !Number.isSafeInteger(record.until) ||
      record.until <= now || record.until > now + retention ||
      !Array.isArray(record.pins) || !Array.isArray(record.alerts)) return null;
  const pins = new Set(record.pins.filter(s => typeof s === "string" && Object.hasOwn(names, s)));
  const alerts = [];
  for (const item of record.alerts) {
    if (!item || !market(item.symbol, item.source) ||
        !["above", "below"].includes(item.direction) || !price(item.target) ||
        !Number.isSafeInteger(item.until) || item.until <= now || item.until > now + 7 * DAY ||
        alerts.some(a => a.symbol === item.symbol)) continue;
    const {symbol, source, direction, target, until} = item;
    alerts.push({symbol, source, direction, target, until});
  }
  return {until: record.until, pins, alerts, watching: !!pins.size && record.watching === true};
}
