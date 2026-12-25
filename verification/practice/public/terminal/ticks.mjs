export const classicSymbols = [
  "AAPL",
  "NVDA",
  "MSFT",
  "AMZN",
  "JPM",
  "XOM",
  "GOOG",
  "TSLA",
];
const starts = [18600, 13950, 41500, 21200, 23200, 11450, 17500, 24100];
export function synthetic(frame, i) {
  const symbol = classicSymbols[i];
  const x = frame + i * 41;
  const mid =
    starts[i] +
    Math.round(
      72 * Math.sin(x * 0.108) +
        13 * Math.sin(x * 0.33) +
        9 * Math.sin(x * 17.83) +
        x * 0.63 * Math.cos(i * 2),
    );
  const stamp = Date.UTC(2026, 0, 5, 14, 30) + frame * 1000;
  const q = {
    symbol,
    time: stamp,
    key: String(stamp),
    bid: mid - 1,
    ask: mid + 1,
    bids: 2 + (x % 11),
    asks: frame === 321 ? 3 : 7 + (x % 10),
  };
  return q;
}
