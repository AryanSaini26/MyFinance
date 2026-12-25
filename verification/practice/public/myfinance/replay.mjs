import { sampleSeries } from "../terminal/strategy.mjs";
export const tape = sampleSeries();
export const initial = () => [0, 0, 5];
export function replay([steps, mask, bps], prices = tape) {
  if (
    ![steps, mask, bps].every(Number.isInteger) ||
    steps < 0 ||
    steps > 6 ||
    mask < 0 ||
    mask >= 2 ** steps ||
    bps < 0 ||
    bps > 100
  )
    throw RangeError("Invalid replay");
  let account = 1000000,
    hold = account,
    invested = false,
    fees = 0,
    peak = account,
    dip = 0;
  const history = [],
    values = [account],
    passive = [hold];
  for (let i = 0; i < steps; i++) {
    const a = 83 + 20 * i,
      b = a + 20,
      next = !!(mask & (1 << i)),
      start = account;
    const fill = prices[a + 1].p;
    const before = Math.round(account * (invested ? fill / prices[a].p : 1));
    const fee = invested !== next ? Math.round((before * bps) / 10000) : 0;
    hold = i
      ? Math.round((hold * fill) / prices[a].p)
      : hold - Math.round((hold * bps) / 10000);
    fees += fee;
    for (let j = a + 1; j <= b; j++) {
      const value = Math.round(
        (before - fee) * (next ? prices[j].p / fill : 1),
      );
      peak = Math.max(peak, value);
      dip = Math.min(dip, value / peak - 1);
      values.push(value);
      passive.push(Math.round((hold * prices[j].p) / fill));
    }
    account = values.at(-1);
    hold = passive.at(-1);
    history.push({
      decision: prices[a].d,
      execution: prices[a + 1].d,
      action: next
        ? invested
          ? "Stay invested"
          : "Buy"
        : invested
          ? "Sell"
          : "Stay in cash",
      fill: next !== invested ? fill : null,
      fee,
      change: account - start,
      balance: account,
    });
    invested = next;
  }
  const end = 83 + 20 * steps,
    series = prices.slice(0, end + 1);
  const average = (k) => series.slice(-k).reduce((v, r) => v + r.p, 0) / k;
  return {
    series,
    average: average(21),
    latest: series.at(-1),
    change: series.at(-1).p / series.at(-21).p - 1,
    account,
    hold,
    fees,
    dip,
    history,
    invested,
    values,
    passive,
  };
}
