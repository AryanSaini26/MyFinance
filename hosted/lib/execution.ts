// One session, one instrument, long only. A decision at today's close
// is evaluated against exactly one subsequent session.
export type Bar = {
  day: string;
  open: number;
  high?: number;
  low?: number;
  close: number;
};
export type Bracket = { stop: number; target: number };
export type Ticket = {
  side: "Buy" | "Sell" | "Wait";
  units: number;
  note: string;
  kind?: "Market" | "Limit" | "Stop";
  trigger?: number;
  protect?: Bracket;
  cancel?: boolean;
};
const valid = (x: number) => Number.isFinite(x) && x >= 0.01 && x <= 1e7;
const cents = (x: number) => Math.round(x * 100);
const quote = (x: number) => Math.max(1, cents(x));
type Exit = { price: number; reason: string };

export function hasRange(b: Bar) {
  return (
    b.high !== undefined &&
    b.low !== undefined &&
    valid(b.high) &&
    valid(b.low) &&
    b.high >= Math.max(b.open, b.close) &&
    b.low <= Math.min(b.open, b.close)
  );
}

function match(
  bar: Bar,
  buy: boolean,
  kind: NonNullable<Ticket["kind"]>,
  level: number,
  bps: number,
): Exit | null {
  const limit = kind === "Limit";
  const execution = (p: number) => quote(p * (1 + (buy ? bps : -bps) / 10000));
  if (kind === "Market")
    return { price: execution(bar.open), reason: "Market at open" };
  // No range is invented for open/close-only files. A limited fill can
  // receive opening price improvement, never a price worse than its limit.
  const above = buy !== limit;
  const hit = (price: number) => (above ? price >= level : price <= level);
  const atOpen = hit(bar.open);
  if (!atOpen && !hit(above ? bar.high! : bar.low!)) return null;
  const raw = execution(atOpen ? bar.open : level);
  return {
    price: limit ? (buy ? Math.min : Math.max)(raw, quote(level)) : raw,
    reason: kind + (atOpen ? " at open" : " touched"),
  };
}

function closeOrder(bar: Bar, bracket: Bracket, bps: number) {
  const stop = match(bar, false, "Stop", bracket.stop, bps);
  const target = match(bar, false, "Limit", bracket.target, bps);
  if (bar.open >= bracket.target) return target;
  if (bar.open <= bracket.stop) return stop;
  if (stop && target) return { ...stop, reason: "Both touched · stop first" };
  return stop ?? target;
}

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
    data.length < 3 ||
    !valid(initial) ||
    fee < 0 ||
    fee > 1000 ||
    bps < 0 ||
    bps > 1000 ||
    !Number.isFinite(fee + bps) ||
    ![1, 100].includes(multiplier) ||
    orders.length >= data.length - start
  )
    throw Error("Invalid replay settings");
  // Validate only the revealed prefix. Even an invalid future candle must
  // not influence an earlier decision, chart, or buy-and-hold comparison.
  const visible = data.slice(0, start + orders.length + 1);
  for (const bar of visible) {
    const ranged = bar.high !== undefined || bar.low !== undefined;
    if (!valid(bar.open) || !valid(bar.close) || (ranged && !hasRange(bar)))
      throw Error("Invalid revealed candle");
  }
  let cash = cents(initial),
    units = 0,
    fees = 0,
    basis = 0,
    realized = 0;
  let active: Bracket | null = null;
  // Buy-and-hold enters at the first tradable open, using the same price
  // friction, cash limit, whole-unit convention and multiplier as the desk.
  let held = 0,
    reserve = cash,
    peak = cash,
    drawdown = 0;
  const audit = orders.map((order, index) => {
    const prior = data[start + index],
      bar = data[start + index + 1];
    if (!index) {
      const entry = quote(bar.open * (1 + bps / 10000)) * multiplier;
      held = Math.max(
        0,
        Math.min(
          Math.floor(4_000_000 / multiplier),
          Math.floor((cash - cents(fee)) / entry),
        ),
      );
      if (held) reserve -= entry * held + cents(fee);
    }
    const { side, note, units: quantity, kind = "Market", trigger = 0 } = order;
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 1e6)
      throw Error("Choose a positive whole quantity");
    if (
      !["Buy", "Sell", "Wait"].includes(side) ||
      !["Market", "Limit", "Stop"].includes(kind) ||
      (kind !== "Market" &&
        (!valid(trigger) || trigger !== cents(trigger) / 100))
    )
      throw Error("Invalid paper order");
    if (
      kind === "Stop" &&
      (side === "Buy" ? trigger <= prior.close : trigger >= prior.close)
    )
      throw Error("Place buy stops above and sell stops below the last close");
    if (side === "Wait" && kind !== "Market")
      throw Error("A wait cannot include a trigger");
    if ((active || order.protect || order.cancel) && side !== "Wait")
      throw Error("Cancel protection before submitting a new trade");
    if (order.cancel && (!active || order.protect))
      throw Error("No bracket to cancel");
    if (order.cancel) active = null;
    if (order.protect) {
      const { stop, target } = order.protect;
      if (
        active ||
        !units ||
        !valid(stop) ||
        !valid(target) ||
        stop !== cents(stop) / 100 ||
        target !== cents(target) / 100 ||
        stop >= prior.close ||
        target <= prior.close
      )
        throw Error("Set a stop below and target above the last close");
      active = { stop, target };
    }
    if ((active || kind !== "Market") && !hasRange(bar))
      throw Error("Conditional orders need complete high and low data");
    const bracket = active;
    const action = bracket ? "Sell" : side;
    const qty = bracket ? units : side === "Wait" ? 0 : quantity;
    const fill = bracket
      ? closeOrder(bar, bracket, bps)
      : side === "Wait"
        ? null
        : match(bar, side === "Buy", kind, trigger, bps);
    let status = bracket
      ? "Bracket working"
      : order.cancel
        ? "Bracket cancelled"
        : side === "Wait"
          ? "No order"
          : "Expired";
    let reason = bracket
      ? "Neither exit reached"
      : side === "Wait"
        ? "No trade"
        : kind + " not reached";
    let price: number | null = null;
    if (fill) {
      const notional = qty * multiplier * fill.price;
      const next =
        cash + (action === "Buy" ? -notional : notional) - cents(fee);
      status =
        action === "Sell" && qty > units
          ? "Insufficient units"
          : next < 0
            ? "Insufficient cash"
            : // Bound both cost basis and future marks even at the largest allowed
              // bar price. No future prices are inspected to decide affordability.
              (action === "Buy" && (units + qty) * multiplier > 4_000_000) ||
                next > 4e15 ||
                !Number.isSafeInteger(notional) ||
                !Number.isSafeInteger(next)
              ? "Order too large"
              : "Filled";
      reason = fill.reason;
      if (status === "Filled") {
        if (action === "Buy") {
          units += qty;
          basis += notional + cents(fee);
        } else {
          const allocated =
            qty === units ? basis : Math.round(basis * (qty / units));
          basis -= allocated;
          realized += notional - cents(fee) - allocated;
          units -= qty;
        }
        price = fill.price / 100;
        cash = next;
        fees += cents(fee);
        active = null;
      }
    }
    const mark = quote(bar.close) * multiplier;
    const equity = cash + units * mark;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, 1 - equity / peak);
    return {
      signal: prior.day,
      day: bar.day,
      side: action,
      qty,
      price,
      status,
      reason,
      note,
      cash: cash / 100,
      units,
      equity: equity / 100,
      hold: (reserve + held * mark) / 100,
      bracket,
      realized: realized / 100,
    };
  });
  const current = visible[visible.length - 1];
  const marked = units * quote(current.close) * multiplier;
  return {
    visible,
    current,
    audit,
    cash: cash / 100,
    units,
    equity: (cash + marked) / 100,
    profit: (cash + marked - cents(initial)) / 100,
    realized: realized / 100,
    unrealized: (marked - basis) / 100,
    fees: fees / 100,
    drawdown,
    hold: (reserve + held * quote(current.close) * multiplier) / 100,
    active: active as Bracket | null,
    remaining: data.length - visible.length,
  };
}
