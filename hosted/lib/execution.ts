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
// Preserve entered decimal prices through the basis-point adjustment. A
// $10 buy with 5 bps costs $10.005, which must round to $10.01, not $10.
function fraction(value: number) {
  const [digits, exponent = "0"] = String(value).split("e");
  const [whole, part = ""] = digits.split(".");
  const scale = part.length - Number(exponent);
  const n = BigInt(whole + part);
  return scale >= 0
    ? [n, 10n ** BigInt(scale)]
    : [n * 10n ** BigInt(-scale), 1n];
}

function halfUp(n: bigint, d: bigint) {
  return Number((2n * n + d) / (2n * d));
}

function cents(value: number, bps = 0) {
  const [n, d] = fraction(value);
  if (bps === 0) return halfUp(n * 100n, d);
  const [rate, units] = fraction(bps);
  return halfUp(n * (10000n * units + rate), d * 100n * units);
}

export function quoteCents(value: number, bps = 0) {
  return Math.max(1, cents(value, bps));
}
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
  const execution = (p: number) => quoteCents(p, buy ? bps : -bps);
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
    price: limit ? (buy ? Math.min : Math.max)(raw, quoteCents(level)) : raw,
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

// Optional, deterministic friction model. The quantity cap is per bar.
// A halt index counts session decisions starting at one. Zero disables it.
export type Friction = { halfSpread: number; capacity: number; halt: number };
export function practice(
  data: Bar[],
  orders: Ticket[],
  initial: number,
  fee: number,
  bps: number,
  multiplier: 1 | 100,
  friction: Friction = { halfSpread: 0, capacity: 0, halt: 0 },
) {
  const { halfSpread, capacity, halt } = friction;
  if (
    !Number.isInteger(capacity) ||
    capacity < 0 ||
    capacity > 1e6 ||
    !Number.isInteger(halt) ||
    halt < 0 ||
    halt > 5000 ||
    !Number.isInteger(halfSpread) ||
    halfSpread < 0 ||
    halfSpread > 500
  )
    throw Error("Invalid spread, capacity or halt");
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
  bps += halfSpread;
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
    const halted = halt === index + 1;
    if (index === (halt === 1 ? 1 : 0)) {
      const entry = quoteCents(bar.open, bps) * multiplier;
      held = Math.max(
        0,
        Math.min(
          capacity || Math.floor(4_000_000 / multiplier),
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
    const requested = bracket ? units : side === "Wait" ? 0 : quantity;
    let qty = requested;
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
    if (halted) {
      reason = "Trading halted";
      status = bracket
        ? "Bracket working"
        : side === "Wait"
          ? "No order"
          : "Expired";
    } else if (fill) {
      const oversold = action === "Sell" && requested > units;
      qty = capacity ? Math.min(capacity, requested) : requested;
      const notional = qty * multiplier * fill.price;
      const next =
        cash + (action === "Buy" ? -notional : notional) - cents(fee);
      status = oversold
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
            qty === units
              ? basis
              : halfUp(BigInt(basis) * BigInt(qty), BigInt(units));
          basis -= allocated;
          realized += notional - cents(fee) - allocated;
          units -= qty;
        }
        price = fill.price / 100;
        cash = next;
        fees += cents(fee);
        if (qty < requested) {
          status = "Partial fill";
          reason += bracket ? " · remainder protected" : " · remainder expired";
        } else active = null;
      }
    }
    const mark = quoteCents(bar.close) * multiplier;
    const equity = cash + units * mark;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, 1 - equity / peak);
    return {
      signal: prior.day,
      day: bar.day,
      side: action,
      requested,
      qty: price === null ? requested : qty,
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
  const marked = units * quoteCents(current.close) * multiplier;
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
    hold: (reserve + held * quoteCents(current.close) * multiplier) / 100,
    active: active as Bracket | null,
    remaining: data.length - visible.length,
  };
}
