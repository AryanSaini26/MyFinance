import { date } from "./validation";
import { cents, decimal } from "./goal-plan";
export type Bar = { day: string; open: number; close: number };
const round = (n: number) => Math.round(n * 100) / 100;
export function fixture(): Bar[] {
  let seed = 1147,
    price = 100;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  return Array.from({ length: 360 }, (_, i) => {
    const day = new Date(Date.UTC(2024, 0, 1, i * 24))
      .toISOString()
      .slice(0, 10);
    const open = round(price * (1 + rand() * 0.012));
    price = round(
      open * (1 + 0.001 + 0.006 * Math.sin(i / 17) + rand() * 0.035),
    );
    return { day, open, close: price };
  });
}
export function bars(text: string) {
  const rows = text.trim().split(/\r?\n/);
  if (rows[0]?.trim().toLowerCase() === "date,open,close") rows.shift();
  if (rows.length < 3 || rows.length > 5000) throw Error("Use 3 to 5,000 bars");
  let last = "";
  return rows.map((row, i) => {
    const [day, a, b, ...rest] = row.split(",").map((x) => x.trim());
    const open = Number(a),
      close = Number(b);
    if (
      rest.length ||
      !date.safeParse(day).success ||
      day <= last ||
      ![open, close].every((x) => x >= 0.01 && x <= 1e7)
    )
      throw Error("Check dates and prices at bar " + (i + 1));
    last = day;
    return { day, open, close };
  });
}
export type Strategy = "Trend" | "Reversal" | "Momentum" | "Hold";
export function replay(
  data: Bar[],
  mode: Strategy,
  fast: number,
  slow: number,
  capital: number,
  fee: number,
  bps: number,
) {
  if (
    !(
      fast >= 1 &&
      fast < slow &&
      slow < data.length &&
      capital > 0 &&
      fee >= 0 &&
      bps >= 0 &&
      bps <= 1000 &&
      [fast, slow].every(Number.isInteger)
    )
  )
    throw Error(
      "Use positive capital and whole windows with fast < slow < bar count",
    );
  let cash = capital,
    shares = 0,
    peak = capital,
    drawdown = 0,
    peakAt = -1,
    worstPeak = -1,
    trough = -1,
    recovery = -1,
    invested = 0,
    costs = 0,
    signal = false;
  const trades = [] as {
    signal: string;
    day: string;
    side: string;
    qty: number;
    price: number;
    cash: number;
  }[];
  const values: number[] = [],
    declines: number[] = [],
    exposure: number[] = [],
    ma: number[] = [];
  let sum = 0;
  data.forEach((bar, i) => {
    // Use the prior close only. No trade can access the current close at the open.
    const side = signal ? 1 : -1;
    const price = Math.max(0.01, round(bar.open * (1 + (side * bps) / 10000)));
    const qty =
      signal && !shares
        ? Math.max(0, Math.floor((cash - fee) / price))
        : !signal && shares && round(shares * price + cash) >= fee
          ? shares
          : 0;
    if (qty) {
      cash = round(cash - side * qty * price - fee);
      shares += side * qty;
      costs = round(costs + fee + side * (price - bar.open) * qty);
      trades.push({
        signal: data[i - 1].day,
        day: bar.day,
        side: signal ? "Buy" : "Sell",
        qty,
        price,
        cash,
      });
    }
    const equity = round(cash + shares * bar.close);
    if (equity >= peak) {
      peak = equity;
      peakAt = i;
      if (trough >= 0 && recovery < 0) recovery = i;
    }
    const loss = 1 - equity / peak;
    if (loss > drawdown) {
      drawdown = loss;
      worstPeak = peakAt;
      trough = i;
      recovery = -1;
    }
    declines.push(-loss);
    exposure.push(equity > 0 ? (shares * bar.close) / equity : 0);
    if (i >= slow && shares > 0) invested++;
    values.push(equity);
    sum += bar.close;
    ma.push(sum);
    const avg = (n: number) => (sum - (ma[i - n] ?? 0)) / n;
    if (i + 1 >= slow)
      signal =
        mode === "Hold" ||
        (mode === "Trend"
          ? avg(fast) > avg(slow)
          : mode === "Reversal"
            ? bar.close < avg(slow)
            : bar.close > data[i + 1 - slow].close);
  });
  return {
    values,
    trades,
    drawdown,
    declines,
    exposure,
    investedFraction: invested / (data.length - slow),
    worst:
      trough < 0
        ? null
        : {
            peak: data[worstPeak]?.day ?? "Opening cash",
            trough: data[trough].day,
            recovery: data[recovery]?.day ?? null,
            barsSincePeak:
              (recovery < 0 ? data.length - 1 : recovery) - worstPeak,
          },
    costs,
    shares,
    cash,
    profit: round(values[values.length - 1] - capital),
  };
}
export function payoff(
  call: boolean,
  long: boolean,
  strike: number,
  premium: number,
  end: number,
  contracts: number,
  fee: number,
) {
  return round(
    (long ? 1 : -1) *
      (Math.max(0, (call ? 1 : -1) * (end - strike)) - premium) *
      100 *
      contracts -
      fee,
  );
}
// Single currency, millionths of one unit, accounting cost allocated on sales, never a tax filing basis.
export function holdings(csv: string) {
  const scale = 1000000n;
  const valueOf = (units: bigint, price: bigint) =>
    (units * price + scale / 2n) / scale;
  const book = new Map<
    string,
    {
      units: bigint;
      cost: bigint;
      price: bigint | null;
      realized: bigint;
      dividends: bigint;
    }
  >();
  let last = "";
  const rows = csv.trim().split(/\r?\n/);
  if (rows.length > 5000) throw Error("Limit the statement to 5,000 rows");
  for (const [i, line] of rows.entries()) {
    const [day, symbol, action, qty, v, f = "0", ...other] = line
      .split(",")
      .map((s) => s.trim());
    const fail = () =>
      Error(
        "Check holding row " +
          (i + 1) +
          " for date, symbol, quantity, price and position",
      );
    if (
      !date.safeParse(day).success ||
      day < last ||
      other.length ||
      !/^[A-Z0-9.-]{1,12}$/.test(symbol) ||
      !/^\d{1,9}(?:\.\d{1,6})?$/.test(qty)
    )
      throw fail();
    last = day;
    const q =
        BigInt(qty.split(".")[0]) * scale +
        BigInt((qty.split(".")[1] ?? "").padEnd(6, "0")),
      price = cents(v),
      fee = cents(f);
    if (
      price < 0n ||
      fee < 0n ||
      ((action === "BUY" || action === "SELL") && q === 0n)
    )
      throw fail();
    const h = book.get(symbol) ?? {
      units: 0n,
      cost: 0n,
      price: null,
      realized: 0n,
      dividends: 0n,
    };
    switch (action) {
      case "BUY":
        h.cost += valueOf(q, price) + fee;
        h.units += q;
        h.price = null;
        break;
      case "SELL": {
        if (q > h.units) throw fail();
        const basis = (h.cost * q + h.units / 2n) / h.units;
        h.realized += valueOf(q, price) - fee - basis;
        h.cost -= basis;
        h.units -= q;
        h.price = null;
        break;
      }
      case "DIV":
        if (q !== h.units || !q) throw fail();
        h.dividends += valueOf(q, price) - fee;
        break;
      case "SPLIT":
        if (!q || price || fee || !h.units) throw fail();
        if (q % scale !== 0n || (h.units * q) / scale > 10n ** 22n)
          throw fail();
        h.units *= q / scale;
        h.price = null;
        break;
      case "MARK":
        if (q !== h.units || fee)
          throw Error("Reconcile " + symbol + " units at row " + (i + 1));
        h.price = price;
        break;
      default:
        throw fail();
    }
    book.set(symbol, h);
  }
  return Array.from(book, ([symbol, h]) => {
    if (h.units && h.price === null)
      throw Error(
        "Add a final MARK with confirmed units and price for " + symbol,
      );
    const value = valueOf(h.units, h.price ?? 0n);
    return {
      symbol,
      units:
        (h.units / scale).toString() +
        (h.units % scale
          ? "." +
            String(h.units % scale)
              .padStart(6, "0")
              .replace(/0+$/, "")
          : ""),
      basis: decimal(h.cost),
      value: decimal(value),
      gain: decimal(value - h.cost),
      realized: decimal(h.realized),
      income: decimal(h.dividends),
    };
  });
}

export type Ticket = {
  side: "Buy" | "Sell" | "Wait";
  units: number;
  note: string;
};
// Reconstruct all positions from decisions. A rejection consumes the next bar
// as well, so the user cannot change the order after seeing its fill price.
export function practice(
  data: Bar[],
  orders: Ticket[],
  initial: number,
  fee: number,
  bps: number,
  multiplier: 1 | 100,
) {
  const start = Math.min(29, Math.floor((data.length - 1) / 3));
  if (
    !Number.isFinite(initial + fee + bps) ||
    initial <= 0 ||
    fee < 0 ||
    bps < 0 ||
    bps > 1000 ||
    orders.length >= data.length - start
  )
    throw Error("Invalid replay settings");
  let cash = round(initial),
    units = 0;
  const audit = orders.map(({ side, units: qty, note }, index) => {
    const i = start + index,
      bar = data[i + 1];
    if (!Number.isInteger(qty) || qty <= 0 || qty > 1000000)
      throw Error("Choose a positive whole quantity");
    const sign = side === "Buy" ? 1 : side === "Sell" ? -1 : 0;
    const price = Math.max(0.01, round(bar.open * (1 + (sign * bps) / 10000)));
    const next = round(cash - sign * qty * multiplier * price - fee);
    const status = !sign
      ? "No order"
      : next < 0
        ? "Insufficient cash"
        : units + sign * qty < 0
          ? "Insufficient units"
          : "Filled";
    if (status === "Filled") {
      cash = next;
      units += sign * qty;
    }
    return {
      signal: data[i].day,
      day: bar.day,
      side,
      qty: sign ? qty : 0,
      price: status === "Filled" ? price : null,
      status,
      note,
      cash,
      units,
      equity: round(cash + units * bar.close * multiplier),
    };
  });
  const visible = data.slice(0, start + orders.length + 1);
  const current = visible[visible.length - 1];
  const equity = round(cash + units * current.close * multiplier);
  return {
    visible,
    current,
    audit,
    cash,
    units,
    equity,
    profit: round(equity - initial),
    remaining: data.length - visible.length,
  };
}

export function settlement(
  call: boolean,
  long: boolean,
  strike: number,
  end: number,
  contracts: number,
  available: number,
  owned: number,
) {
  const shares = 100 * contracts,
    active = call ? end > strike : end < strike;
  const buying = call === long;
  const cash = buying ? round(shares * strike) : 0,
    stock = buying ? 0 : shares;
  return {
    active,
    cash,
    stock,
    required: Math.max(0, stock - owned),
    shortfall: round(Math.max(0, cash - available)),
    units: active ? (buying ? shares : -shares) : 0,
    amount: active ? round((buying ? -1 : 1) * shares * strike) : 0,
  };
}
