/** Seed with 20 closes, then weight each new observation by 2/(20+1).
 * The chart may crop the result, but the calculation includes earlier revealed bars.
 */
export function ema20(rows: readonly { close: number }[]) {
  let value = 0;
  return rows.map(({ close }, i) => {
    if (i < 20) {
      value += close;
      if (i < 19) return null;
      value /= 20;
    } else {
      value += (2 / 21) * (close - value);
    }
    return value;
  });
}
