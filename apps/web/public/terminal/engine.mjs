// Prices and cash are integer USD cents. Each quote represents fresh, finite liquidity.
export const positive = (n) => Number.isSafeInteger(n) && n > 0;
const assert = (v, message) => {
  if (!v) throw Error(message);
};
const ticker = /^[A-Z][A-Z.]{0,8}$/;
export function account(id, balance = 1000000) {
  assert(positive(balance) && balance <= 1e10, "Invalid opening balance");
  return {
    id,
    opening: balance,
    cash: balance,
    positions: {},
    orders: [],
    quotes: {},
    fills: [],
    realized: 0,
    seq: 0,
    alerts: [],
    alertSeq: 0,
  };
}
export function totals(a) {
  let exposure = 0,
    basis = 0;
  for (const [s, p] of Object.entries(a.positions)) {
    exposure += p.qty * a.quotes[s].bid;
    basis += p.cost;
  }
  return { exposure, equity: a.cash + exposure, open: exposure - basis };
}
export function freeShares(a, symbol) {
  const reserved = a.orders.reduce(
    (n, o) =>
      n +
      (o.status === "open" &&
      o.symbol === symbol &&
      o.side === "sell" &&
      (!o.peer || o.id < o.peer)
        ? o.left
        : 0),
    0,
  );
  return (a.positions[symbol]?.qty || 0) - reserved;
}
const validPrice = (v) => positive(v) && v <= 1e8;
export function submit(
  a,
  {
    symbol,
    side,
    kind,
    qty,
    trigger = 0,
    limit = 0,
    tif = "gtc",
    exits = null,
    fee = 0,
    slip = 0,
  },
  time,
) {
  assert(ticker.test(symbol) && a.quotes[symbol], "Select a quoted instrument");
  assert(
    ["buy", "sell"].includes(side) &&
      ["market", "limit", "stop", "stop-limit"].includes(kind),
    "Invalid order",
  );
  assert(positive(qty) && qty <= 100000, "Enter 1–100,000 whole shares");
  assert(
    kind === "market" || (positive(trigger) && trigger <= 1e8),
    "Enter a positive trigger price",
  );
  const q = a.quotes[symbol],
    buy = side === "buy";
  assert(
    !kind.startsWith("stop") || (buy ? trigger > q.ask : trigger < q.bid),
    "Buy stops go above ask, sell stops below bid",
  );
  assert(
    tif === "gtc" || (tif === "ioc" && !kind.startsWith("stop")),
    "Immediate or cancel requires market or limit",
  );
  assert(
    kind !== "stop-limit" || validPrice(limit),
    "Enter a valid limit price",
  );
  assert(
    [fee, slip].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 100),
    "Use whole cents from 0 to 100 for costs",
  );
  const basis =
    kind === "stop-limit" ? limit : kind === "market" ? q.ask : trigger;
  if (exits)
    assert(
      buy &&
        validPrice(exits.stop) &&
        validPrice(exits.target) &&
        exits.stop < basis &&
        exits.target > basis,
      "Place the stop below and the target above the entry estimate",
    );
  assert(
    buy
      ? qty *
          (basis + fee + (kind === "market" || kind === "stop" ? slip : 0)) <=
          a.cash
      : qty <= freeShares(a, symbol),
    buy
      ? "Insufficient paper cash"
      : "Insufficient free shares. Cancel pending exits first.",
  );
  const o = {
    id: ++a.seq,
    symbol,
    side,
    kind,
    qty,
    trigger,
    limit,
    tif,
    exits,
    fee,
    slip,
    left: qty,
    status: "open",
    time,
    armed: false,
  };
  a.orders.push(o);
  return o;
}
export function cancel(a, id) {
  const o = a.orders.find((o) => o.id === id && o.status === "open");
  assert(o, "Order is no longer open");
  o.status = "cancelled";
  if (o.peer) {
    const other = a.orders.find((x) => x.id === o.peer);
    if (other?.status === "open") other.status = "cancelled";
  }
}
// Each entry fill creates a pair for exactly those shares. Both legs draw
// from one remaining quantity and first become eligible on the following quote.
function protect(a, o, qty, time) {
  const id = a.seq + 1;
  for (const [kind, trigger, peer] of [
    ["stop", o.exits.stop, id + 1],
    ["limit", o.exits.target, id],
  ]) {
    a.orders.push({
      id: ++a.seq,
      peer,
      fee: o.fee,
      slip: o.slip,
      parent: o.id,
      side: "sell",
      kind,
      trigger,
      time,
      symbol: o.symbol,
      qty,
      left: qty,
      status: "open",
      armed: false,
      tif: "gtc",
    });
  }
}
export function quote(a, q) {
  if (
    !q ||
    !ticker.test(q.symbol) ||
    ![q.bid, q.ask, q.bids, q.asks, q.time].every(positive) ||
    q.ask < q.bid ||
    q.ask > 1e8 ||
    !/^\d{9,20}$/.test(q.key)
  )
    return false;
  const old = a.quotes[q.symbol];
  if (old && BigInt(old.key) >= BigInt(q.key)) return false;
  a.quotes[q.symbol] = { ...q };
  let { bids, asks } = q;
  for (const alarm of a.alerts || []) {
    if (
      alarm.status === "watching" &&
      alarm.symbol === q.symbol &&
      (alarm.above ? q.bid >= alarm.at : q.bid <= alarm.at)
    ) {
      alarm.status = "triggered";
      alarm.time = q.time;
      alarm.price = q.bid;
    }
  }
  const count = a.orders.length;
  for (let index = 0; index < count; index++) {
    const o = a.orders[index];
    if (o.symbol !== q.symbol || o.status !== "open" || q.time < o.time)
      continue;
    const buy = o.side === "buy";
    let price = buy ? q.ask : q.bid;
    if (o.kind.startsWith("stop") && !o.armed) {
      if (buy ? price < o.trigger : price > o.trigger) continue;
      o.armed = true;
    }
    const bound =
      o.kind === "limit" ? o.trigger : o.kind === "stop-limit" ? o.limit : 0;
    if (o.tif === "ioc") o.status = "expired";
    if (bound && (buy ? price > bound : price < bound)) continue;
    // Charge adverse slippage after triggering. Limits still bound the execution price.
    const raw = price;
    price = buy
      ? Math.min(price + (o.slip || 0), bound || Infinity)
      : Math.max(price - (o.slip || 0), bound || 1);
    const perShare = Math.min(price, o.fee || 0);
    const p = a.positions[q.symbol] ?? { qty: 0, cost: 0, realized: 0 };
    const available = buy ? Math.floor(a.cash / (price + perShare)) : p.qty;
    if (!available) {
      o.status = "rejected";
      continue;
    }
    const qty = Math.min(o.left, buy ? asks : bids, available);
    if (!qty) continue;
    const value = (price + (buy ? perShare : -perShare)) * qty;
    if (buy) {
      asks -= qty;
      p.cost += value;
      p.qty += qty;
      a.cash -= value;
    } else {
      const cost = Number(
        (BigInt(p.cost) * BigInt(qty) + BigInt(Math.floor(p.qty / 2))) /
          BigInt(p.qty),
      );
      bids -= qty;
      p.qty -= qty;
      p.cost -= cost;
      a.cash += value;
      p.realized += value - cost;
      a.realized += value - cost;
    }
    a.positions[q.symbol] = p;
    o.left -= qty;
    if (!o.left) o.status = "filled";
    if (o.exits) protect(a, o, qty, q.time);
    if (o.peer) {
      const sibling = a.orders.find((x) => x.id === o.peer);
      sibling.left -= qty;
      sibling.reduced = (sibling.reduced || 0) + qty;
      if (!sibling.left) sibling.status = "cancelled";
    }
    a.fills.push({
      id: o.id + "-" + q.key,
      symbol: o.symbol,
      qty,
      price,
      fee: perShare * qty,
      slippage: Math.abs(price - raw) * qty,
      side: o.side,
      time: q.time,
    });
  }
  return true;
}
export function iex(m, now = Date.now()) {
  if (m.T !== "q" || typeof m.t !== "string" || !ticker.test(m.S)) return;
  const time = Date.parse(m.t);
  if (!positive(time) || now - time > 15000 || time > now + 2000) return;
  const ns = (m.t.match(/\.(\d+)Z$/)?.[1] || "").padEnd(9, "0").slice(0, 9);
  return {
    symbol: m.S,
    time,
    key: String(Math.floor(time / 1000)) + ns,
    bid: Math.round(m.bp * 100),
    ask: Math.round(m.ap * 100),
    bids: m.bs * 100,
    asks: m.as * 100,
  };
}
export function reduce(a, e) {
  if (e.type === "quote") return quote(a, e.q);
  if (e.type === "order") return submit(a, e.ticket, e.time);
  if (e.type === "alert") {
    const q = a.quotes[e.symbol];
    assert(
      q && validPrice(e.at) && e.at !== q.bid,
      "Choose a price above or below bid",
    );
    a.alerts ??= [];
    a.alertSeq ??= 0;
    assert(
      a.alerts.filter((x) => x.status === "watching").length < 50,
      "Limit of 50 active alerts",
    );
    a.alerts.push({
      id: ++a.alertSeq,
      at: e.at,
      symbol: e.symbol,
      above: e.at > q.bid,
      status: "watching",
    });
    return;
  }
  if (e.type === "dismiss") {
    const alert = a.alerts?.find((x) => x.id === e.id);
    assert(alert, "Unknown alert");
    alert.status = "dismissed";
    return;
  }
  if (e.type === "cancelAll") {
    for (const order of a.orders)
      if (order.status === "open") cancel(a, order.id);
    return;
  }
  if (e.type === "cancel") return cancel(a, e.id);
  throw Error("Unknown event");
}
export function replay(id, events) {
  const a = account(id);
  for (const e of events) reduce(a, e);
  return a;
}
