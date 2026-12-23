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
export function submit(a, { symbol, side, kind, qty, trigger = 0 }, time) {
  assert(ticker.test(symbol) && a.quotes[symbol], "Select a quoted instrument");
  assert(
    ["buy", "sell"].includes(side) &&
      ["market", "limit", "stop"].includes(kind),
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
    kind !== "stop" || (buy ? trigger > q.ask : trigger < q.bid),
    "Buy stops go above ask, sell stops below bid",
  );
  const reserved = a.orders
    .filter(
      (o) => o.status === "open" && o.symbol === symbol && o.side === "sell",
    )
    .reduce((n, o) => n + o.left, 0);
  assert(
    buy
      ? qty * (kind === "market" ? q.ask : trigger) <= a.cash
      : qty + reserved <= (a.positions[symbol]?.qty || 0),
    buy ? "Insufficient paper cash" : "Insufficient uncommitted shares",
  );
  const o = {
    id: ++a.seq,
    symbol,
    side,
    kind,
    qty,
    trigger,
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
  for (const o of a.orders) {
    if (o.symbol !== q.symbol || o.status !== "open" || q.time < o.time)
      continue;
    const buy = o.side === "buy",
      price = buy ? q.ask : q.bid;
    if (o.kind === "limit" && (buy ? price > o.trigger : price < o.trigger))
      continue;
    if (o.kind === "stop" && !o.armed) {
      if (buy ? price < o.trigger : price > o.trigger) continue;
      o.armed = true;
    }
    const p = a.positions[q.symbol] ?? { qty: 0, cost: 0, realized: 0 };
    const available = buy ? Math.floor(a.cash / price) : p.qty;
    if (!available) {
      o.status = "rejected";
      continue;
    }
    const qty = Math.min(o.left, buy ? asks : bids, available);
    if (!qty) continue;
    const value = price * qty;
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
    a.fills.push({
      id: o.id + "-" + q.key,
      symbol: o.symbol,
      qty,
      price,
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
  if (e.type === "cancel") return cancel(a, e.id);
  throw Error("Unknown event");
}
export function replay(id, events) {
  const a = account(id);
  for (const e of events) reduce(a, e);
  return a;
}
