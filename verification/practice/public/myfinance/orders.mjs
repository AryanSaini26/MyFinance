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
export const open = (o) => o.status === "waiting" || o.status === "triggered";
export function free(state, symbol) {
  const p = portfolio(state.fills);
  let cash = p.cash,
    units = p.holdings[symbol]?.units || 0;
  for (const o of state.orders || [])
    if (open(o)) {
      if (o.side === "buy") cash -= o.reserve;
      else if (o.symbol === symbol) units -= o.units;
    }
  return { cash, units };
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
// FIFO per symbol. A snapshot shares one finite top level across eligible orders.
// Stops stay triggered if they must wait for size or their limit price.
export function match(state, q, now = Date.now()) {
  if (!state.orders?.some(open)) return state;
  let changed = false;
  const fills = state.fills.slice();
  let available = free(state, q?.symbol).cash;
  let buySize = q?.buySize,
    sellSize = q?.sellSize;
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
      o.symbol !== q.symbol ||
      q.at < o.created
    )
      return o;
    const buy = o.side === "buy",
      px = buy ? q.ask : q.bid;
    if (o.stop && o.status === "waiting") {
      if (buy ? px < o.stop : px > o.stop) return o;
      changed = true;
      o = { ...o, status: "triggered" };
    }
    if (o.limit && (buy ? px > o.limit : px < o.limit)) return o;
    if ((buy ? buySize : sellSize) < o.units) return o;
    const cost = gross(o.units, px);
    if (!cost) return o;
    changed = true;
    available += o.reserve;
    if (fills.length >= 1000 || (buy && cost + fee(cost) > available))
      return { ...o, status: "rejected" };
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
    });
    return { ...o, status: "filled" };
  });
  return changed ? { ...state, orders, fills } : state;
}
