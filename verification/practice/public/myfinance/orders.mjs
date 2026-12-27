import {
  names,
  gross,
  fee,
  portfolio,
  fresh,
  validId,
  venues,
  isStock,
} from "./ledger.mjs";
export const styles = {
  limit: "Limit",
  stop: "Stop market",
  "stop-limit": "Stop limit",
};
const safe = (n) => Number.isSafeInteger(n) && n >= 1 && n <= 1e13;
const ensure = (x, msg) => {
  if (!x) throw Error(msg);
};
// Client observations document the review only. Execution always uses the
// independently selected book (server book for signed-in orders).
export const snapshot = (q) => [q.at, q.bid, q.ask];
// Observation time and arrival time are distinct. A single pass may trigger
// and fill on one book. Once that pass ends, another check needs a later book,
// even if the provider changes its prices or size at the same timestamp.
export function stopQuoteIssue(
  trigger,
  triggeredAt,
  book,
  now,
  samePass = false,
) {
  if (
    !Array.isArray(trigger) ||
    trigger.length !== 3 ||
    !trigger.every(safe) ||
    trigger[2] <= trigger[1] ||
    !safe(triggeredAt)
  )
    return "Stop time unavailable · cancel and replace";
  if (now < triggeredAt || book[0] < trigger[0])
    return "Quote predates stop trigger";
  if (book[0] === trigger[0]) {
    if (book[1] !== trigger[1] || book[2] !== trigger[2])
      return "Conflicting quote at stop trigger time";
    if (!samePass || now !== triggeredAt) return "Waiting for a newer quote";
  }
}
export function reviewed(a, now) {
  if (a.reviewed === undefined) return;
  const v = a.reviewed;
  ensure(
    Array.isArray(v) &&
      v.length === 3 &&
      v.every(safe) &&
      v[2] > v[1] &&
      fresh({ at: v[0] }, now) &&
      v[a.side === "buy" ? 2 : 1] === a.reference,
    "Review quote expired or changed. Review the order again.",
  );
  return v.slice();
}
export const open = (o) => o.status === "waiting" || o.status === "triggered";
// Lock an existing position or working order to its actual reference.
// Recompute from the ledger so older accounts need no migration.
export function pinned(state, symbol) {
  let units = 0,
    source;
  for (const f of state.fills)
    if (f.symbol === symbol) {
      if (!units) source = f.source;
      units += f.side === "buy" ? f.units : -f.units;
    }
  return units
    ? source
    : state.orders?.find((o) => open(o) && o.symbol === symbol)?.source;
}
export function sameMarket(state, symbol, source) {
  const held = pinned(state, symbol);
  ensure(
    !held || held === source,
    "This position or order uses " +
      held +
      ". Wait for that market or cancel its pending orders.",
  );
}
export function reason(value) {
  if (value == null) return "";
  ensure(
    typeof value === "string" &&
      value.trim().length <= 160 &&
      !/[\x00-\x1f]/.test(value),
    "Use one line of up to 160 characters.",
  );
  return value.trim();
}
// Timestamp is the observation identity on this instrument. Size is conserved
// across market actions, sweeps and retries even after closed orders roll off.
export function remaining(fills, q, side) {
  let left = side === "buy" ? q.buySize : q.sellSize;
  for (const f of fills)
    if (
      f.quotedAt === q.at &&
      f.symbol === q.symbol &&
      f.source === q.source &&
      f.side === side
    )
      left -= f.units;
  return Math.max(0, left);
}
export function skipReason(o, q, fills, now = Date.now()) {
  if (now >= o.expires) return "Expiry due";
  if (!fresh(q, now) || q.source !== o.source || q.symbol !== o.symbol)
    return "Waiting for a fresh " + o.source + " quote";
  if (q.at < o.created) return "Quote predates order";
  if (o.status === "triggered") {
    const wait = stopQuoteIssue(o.trigger, o.triggeredAt, snapshot(q), now);
    if (wait) return wait;
  }
  const buy = o.side === "buy",
    px = buy ? q.ask : q.bid;
  if (o.stop && o.status === "waiting" && (buy ? px < o.stop : px > o.stop))
    return "Stop not reached";
  if (o.limit && (buy ? px > o.limit : px < o.limit)) return "Outside limit";
  if (remaining(fills, q, o.side) < o.units)
    return "Too little size for a full fill";
  if (!gross(o.units, px)) return "Below one cent";
  return "Eligible at this quote · awaiting check";
}
export function free(state, symbol) {
  const p = portfolio(state.fills);
  let cash = p.cash,
    pending = 0,
    units = p.holdings[symbol]?.units || 0;
  for (const o of state.orders || [])
    if (open(o)) {
      pending++;
      if (o.side === "buy") cash -= o.reserve;
      else if (o.symbol === symbol) units -= o.units;
    }
  return { cash, units, total: p.cash, reserved: p.cash - cash, pending };
}
export function submit(state, a, q, now) {
  const { side, id, symbol, units, source, kind, limit, stop } = a;
  ensure(
    validId(id) &&
      typeof symbol === "string" &&
      Object.hasOwn(names, symbol) &&
      ["buy", "sell"].includes(side) &&
      safe(units) &&
      units <= 1e12 &&
      typeof kind === "string" &&
      Object.hasOwn(styles, kind),
    "Check the order details.",
  );
  ensure(
    venues.includes(source) &&
      isStock(symbol) === (source === venues[2]) &&
      fresh(q, now) &&
      q.source === source &&
      q.symbol === symbol,
    "Check the quote and try again.",
  );
  sameMarket(state, symbol, source);
  ensure(
    a.reference === undefined || safe(a.reference),
    "Check the reference price.",
  );
  const buy = side === "buy";
  ensure(kind === "stop" ? limit === 0 : safe(limit), "Enter a limit price.");
  ensure(kind === "limit" ? stop === 0 : safe(stop), "Enter a stop price.");
  if (stop)
    ensure(
      buy ? stop > q.ask : stop < q.bid,
      buy
        ? "Set your buy stop above the ask."
        : "Set your sell stop below the bid.",
    );
  const pending = (state.orders || []).filter(open);
  ensure(
    pending.length < 20 && pending.length + state.fills.length < 1000,
    "Cancel an order or export and reset your portfolio.",
  );
  const available = free(state, symbol);
  const amount = gross(units, limit || stop);
  ensure(amount >= 1, "Order value must reach one cent.");
  const reserve = buy ? amount + fee(amount) : 0;
  ensure(
    buy ? reserve <= available.cash : units <= available.units,
    buy ? "Not enough unreserved cash." : "Not enough unreserved units.",
  );
  const order = {
    side,
    id,
    symbol,
    units,
    source,
    kind,
    limit,
    stop,
    reserve,
    thesis: reason(a.thesis),
    reference: a.reference,
    reviewed: reviewed(a, now),
    created: now,
    expires: now + 86400000,
    status: "waiting",
  };
  return {
    ...state,
    orders: [
      ...(state.orders || []).filter((o) => !open(o)).slice(-99),
      ...pending,
      order,
    ],
  };
}
export function cancel(state, id) {
  ensure(
    state.orders?.some((o) => o.id === id && open(o)),
    "Order already closed. Refresh to review.",
  );
  return {
    ...state,
    orders: state.orders.map((o) =>
      o.id === id ? { ...o, status: "cancelled" } : o,
    ),
  };
}
// Arrival order among fully eligible orders. Oversize orders wait without blocking smaller ones. A snapshot shares one finite top level across eligible orders.
// Stops stay triggered if they must wait for size or their limit price.
export function match(state, q, now = Date.now()) {
  if (!state.orders?.some(open)) return state;
  let changed = false;
  const fills = state.fills.slice();
  let available = free(state, q?.symbol).cash;
  let buySize = q && remaining(fills, q, "buy"),
    sellSize = q && remaining(fills, q, "sell");
  const locked = q && pinned(state, q.symbol);
  const orders = state.orders.map((o) => {
    if (!open(o)) return o;
    if (now >= o.expires) {
      changed = true;
      available += o.reserve;
      return { ...o, status: "expired" };
    }
    if (
      !fresh(q, now) ||
      o.source !== q.source ||
      (locked && locked !== o.source) ||
      o.symbol !== q.symbol ||
      q.at < o.created ||
      (o.status === "triggered" &&
        stopQuoteIssue(o.trigger, o.triggeredAt, snapshot(q), now))
    )
      return o;
    const buy = o.side === "buy",
      px = buy ? q.ask : q.bid;
    if (o.stop && o.status === "waiting") {
      if (buy ? px < o.stop : px > o.stop) return o;
      changed = true;
      o = { ...o, status: "triggered", trigger: snapshot(q), triggeredAt: now };
    }
    if (o.limit && (buy ? px > o.limit : px < o.limit)) return o;
    if ((buy ? buySize : sellSize) < o.units) return o;
    const cost = gross(o.units, px);
    if (!cost) return o;
    changed = true;
    available += o.reserve;
    if (fills.length >= 1000 || (buy && cost + fee(cost) > available))
      return {
        ...o,
        status: "rejected",
        reason:
          fills.length >= 1000
            ? "Fill limit reached"
            : "Insufficient cash after price change",
      };
    if (buy) {
      buySize -= o.units;
      available -= cost + fee(cost);
    } else {
      sellSize -= o.units;
      available += cost - fee(cost);
    }
    fills.push({
      symbol: o.symbol,
      id: o.id,
      side: o.side,
      units: o.units,
      source: o.source,
      px,
      at: now,
      quotedAt: q.at,
      kind: o.kind,
      reference: o.reference,
      reviewed: o.reviewed,
      executed: snapshot(q),
      feeBps: 5,
      created: o.created,
      stop: o.stop,
      limit: o.limit,
      trigger: o.trigger,
      triggeredAt: o.triggeredAt,
      levelSize: buy ? q.buySize : q.sellSize,
      thesis: o.thesis || "",
    });
    return { ...o, status: "filled" };
  });
  return changed ? { ...state, orders, fills } : state;
}
