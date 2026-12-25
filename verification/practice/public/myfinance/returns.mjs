import { gross, fee, fresh, portfolio } from "./ledger.mjs";
export const periods = {
  "1D": [900000, 96],
  "1W": [3600000, 168],
  "1M": [14400000, 180],
};
export const keyOf = (r) => r.symbol + "@" + r.source;
const startCash = 1_000_000;
// Maximum affordable micro-units for a fee-inclusive cash benchmark.
function hold(cents, px) {
  if (cents < 1 || !px) return null;
  let lo = 0,
    hi = Math.min(
      Number.MAX_SAFE_INTEGER,
      Math.ceil(((cents + 1) * 1e10) / px),
    );
  while (lo < hi) {
    const mid = lo + Math.ceil((hi - lo) / 2);
    const cost = gross(mid, px);
    if (cost + fee(cost) > cents) hi = mid - 1;
    else lo = mid;
  }
  const cost = gross(lo, px);
  return cost && lo ? { units: lo, cash: cents - cost - fee(cost) } : null;
}
export function windowFor(period, now) {
  const [step, n] = periods[period];
  const end = now - (now % step);
  return { step, end, start: end - (n - 1) * step };
}
// Cover positions already held at the left edge and fills inside this range.
export function needed(rows, period, now) {
  if (!rows.length) return [];
  const { start } = windowFor(period, now);
  const keys = new Map(),
    older = new Map();
  for (const f of rows) {
    if (f.at >= start) keys.set(keyOf(f), f);
    else {
      const before = older.get(f.symbol);
      older.set(f.symbol, {
        f: before?.units ? before.f : f,
        units: (before?.units || 0) + (f.side === "buy" ? 1 : -1) * f.units,
      });
    }
  }
  for (const { f, units } of older.values()) if (units) keys.set(keyOf(f), f);
  keys.set(keyOf(rows[0]), rows[0]);
  return Array.from(keys.values(), ({ symbol, source }) => ({
    symbol,
    source,
  }));
}
export function historyMap(series, source, period, now) {
  const { start, step } = windowFor(period, now);
  if (series?.source !== source || series.points?.length !== periods[period][1])
    return null;
  const result = new Map();
  for (const [i, [t, c]] of series.points.entries()) {
    if (t !== start + i * step || !Number.isFinite(c) || c <= 0 || c > 1e7)
      return null;
    result.set(t, Math.round(c * 1e6));
  }
  return result;
}
export function performanceData(
  fills,
  period,
  history,
  books,
  now = Date.now(),
) {
  const { rows, fees, realized } = portfolio(fills);
  if (!rows.length) return null;
  const { start, step, end } = windowFor(period, now);
  const price = (key, t, current = false) => {
    if (!current) return history.get(key)?.get(t);
    const q = books.get(key);
    return fresh(q, now) &&
      keyOf(q) === key &&
      Number.isSafeInteger(q.bid) &&
      q.bid > 0
      ? q.bid
      : null;
  };
  const first = rows[0],
    bench = keyOf(first),
    positions = new Map(),
    points = [];
  let i = 0,
    cash = startCash,
    reference = null,
    base = null,
    peak = 0,
    drawdown = 0;
  const record = (t, live = false) => {
    while (i < rows.length && rows[i].at <= t) {
      const r = rows[i++],
        old = positions.get(r.symbol);
      const units = (old?.units || 0) + (r.side === "buy" ? 1 : -1) * r.units;
      if (units) positions.set(r.symbol, { units, key: old?.key || keyOf(r) });
      else positions.delete(r.symbol);
      cash = r.cash;
    }
    let value = cash;
    for (const p of positions.values()) {
      const px = price(p.key, t, live);
      if (!px) {
        value = null;
        break;
      }
      value += gross(p.units, px);
    }
    const px = price(bench, t, live);
    if (!points.length) {
      base = value;
      reference = hold(base, px);
    }
    points.push({
      t,
      value,
      benchmark:
        reference && px ? reference.cash + gross(reference.units, px) : null,
    });
  };
  if (first.at >= start) {
    // Compare from the same moment, before the first fee on either strategy.
    base = startCash;
    reference = hold(base, first.px);
    points.push({ t: first.at, value: base, benchmark: base });
  }
  for (let t = start; t <= end; t += step)
    if (t > first.at && t < now) record(t);
  record(now, true);
  const tail = points.at(-1),
    complete = points.every((p) => p.value !== null);
  if (complete)
    for (const p of points) {
      peak = Math.max(peak, p.value);
      if (peak > 0) drawdown = Math.min(drawdown, p.value / peak - 1);
    }
  return {
    points,
    complete,
    base,
    bench,
    fees,
    realized,
    drawdown: complete ? drawdown : null,
    equity: tail.value,
    net: tail.value === null ? null : tail.value - startCash,
    unrealized: tail.value === null ? null : tail.value - startCash - realized,
    change: base && tail.value !== null ? tail.value / base - 1 : null,
    benchmark:
      base && tail.benchmark !== null ? tail.benchmark / base - 1 : null,
  };
}
