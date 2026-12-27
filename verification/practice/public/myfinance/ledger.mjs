import { validateFlow, project } from "./cashflow.mjs";
import {
  submit,
  snapshot,
  reviewed,
  match,
  cancel,
  free,
  open,
  sameMarket,
  remaining,
  reason,
} from "./orders.mjs";
export const stocks = {
  AAPL: "Apple",
  NVDA: "NVIDIA",
  MSFT: "Microsoft",
  TSLA: "Tesla",
  AMZN: "Amazon",
};
export const isStock = (s) => Object.hasOwn(stocks, s);
export const instrument = (s) => (isStock(s) ? "xyz:" + s : s);
export const names = {
  ...stocks,
  BTC: "Bitcoin",
  ETH: "Ethereum",
  SOL: "Solana",
  LINK: "Chainlink",
  AVAX: "Avalanche",
};
export const kinds = [
  "Housing",
  "Groceries",
  "Transport",
  "Dining",
  "Bills",
  "Other",
];
export const blank = () => ({ months: {}, fills: [] });
export const venues = ["Hyperliquid", "Kraken", "trade[XYZ]"];
const num = (x, min = 0, max = 1e9) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
function check(ok, msg = "Check the values and try again.") {
  if (!ok) throw Error(msg);
}
export function quote(symbol, source, at, bid, ask, bidSize, askSize) {
  const q = {
    symbol,
    source,
    at,
    bid: Math.round(+bid * 1e6),
    ask: Math.round(+ask * 1e6),
    buySize: Math.floor(+askSize * 1e6),
    sellSize: Math.floor(+bidSize * 1e6),
  };
  check(
    Object.hasOwn(names, symbol) &&
      venues.includes(source) &&
      num(at, 1, 1e14) &&
      num(q.bid, 1, 1e13) &&
      num(q.ask, q.bid + 1, 1e13) &&
      num(q.buySize, 1, 9e15) &&
      num(q.sellSize, 1, 9e15),
    "Invalid quote.",
  );
  return q;
}
export function fromBook(book, symbol) {
  check(book?.coin === instrument(symbol));
  const [[b], [a]] = book.levels;
  return quote(
    symbol,
    isStock(symbol) ? venues[2] : venues[0],
    book.time,
    b.px,
    a.px,
    b.sz,
    a.sz,
  );
}
export const fresh = (q, now = Date.now()) =>
  !!q && q.at >= now - 12000 && q.at <= now + 3000;
// Micro-units times micro-dollars, rounded half up to the nearest cent.
export const gross = (units, px) =>
  Number((BigInt(units) * BigInt(px) + 5000000000n) / 10000000000n);
export const fee = (n) => Math.floor((n + 1000) / 2000);
export function portfolio(fills) {
  let cash = 1000000,
    realized = 0,
    fees = 0;
  const holdings = Object.fromEntries(
    Object.keys(names).map((s) => [s, { units: 0, cost: 0 }]),
  );
  const rows = fills.map((f) => {
    const p = holdings[f.symbol],
      buy = f.side === "buy",
      amount = gross(f.units, f.px),
      cost = fee(amount);
    const debit = buy ? amount + cost : cost - amount;
    const released = buy
      ? 0
      : Number(
          (BigInt(p.cost) * BigInt(f.units) + BigInt(Math.floor(p.units / 2))) /
            BigInt(p.units),
        );
    const pnl = buy ? 0 : -debit - released;
    p.units += buy ? f.units : -f.units;
    p.cost += buy ? debit : -released;
    realized += pnl;
    fees += cost;
    cash -= debit;
    return { ...f, amount, fee: cost, pnl, cash };
  });
  return { cash, realized, fees, holdings, rows };
}
export const validMonth = (m) =>
  typeof m === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(m);
export const validId = (id) =>
  typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
export const orderConflict =
  "This order ID already belongs to a different request. Check your order history.";

// Compare accepted inputs only. Execution price, a later note and order status
// can all differ from the original request. A fill retains this evidence after
// its closed order leaves the bounded history.
function sameIntent(saved, action) {
  const trade = !saved.kind || saved.kind === "market";
  if (trade !== (action.type === "trade")) return false;
  const keys = ["side", "symbol", "units", "source"];
  if (!trade) keys.push("kind", "stop", "limit");
  if (!keys.every((key) => saved[key] === action[key])) return false;
  const thesis = action.thesis ?? "";
  if (
    typeof thesis !== "string" ||
    /[\x00-\x1f]/.test(thesis) ||
    (saved.thesis ?? "") !== thesis.trim()
  )
    return false;
  const book = saved.reviewed;
  // Older receipts captured the reviewed price in the book only. If neither
  // is available a market retry cannot be confirmed from its execution price.
  const reference = saved.reference ?? book?.[saved.side === "buy" ? 2 : 1];
  if ((trade && reference === undefined) || action.reference !== reference)
    return false;
  return book === undefined
    ? action.reviewed === undefined
    : Array.isArray(action.reviewed) &&
        action.reviewed.length === 3 &&
        book.every((value, i) => value === action.reviewed[i]);
}

export function retryStatus(s, a) {
  if (["trade", "submit"].includes(a?.type)) {
    if (!validId(a.id)) return "new";
    const prior =
      s.orders?.find((o) => o.id === a.id) ??
      s.fills.find((f) => f.id === a.id);
    if (!prior) return "new";
    return sameIntent(prior, a) ? "replay" : "conflict";
  }
  if (!["bill", "expense"].includes(a?.type) || !validMonth(a.month))
    return "new";
  const plan = s.months[a.month];
  const rows = a.type === "bill" ? plan?.bills : plan?.expenses;
  return rows?.some(
    (e) =>
      e.id === a.id &&
      e.day === a.day &&
      e.kind === a.kind &&
      e.amount === a.amount,
  )
    ? "replay"
    : "new";
}

export const duplicate = (s, a) => retryStatus(s, a) === "replay";

function entry(day, kind, amount, month) {
  check(
    num(kind, 0, kinds.length - 1) &&
      num(amount, 1) &&
      typeof day === "string" &&
      day.length === 10 &&
      day.startsWith(month + "-") &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day,
    "Enter an amount and a date in this month.",
  );
  return { day, kind, amount };
}
export function apply(s, a, q, now = Date.now()) {
  check(a && typeof a === "object");
  const retry = retryStatus(s, a);
  check(retry !== "conflict", orderConflict);
  if (retry === "replay") return s;
  if (a.type === "reset") return { months: s.months, fills: [] };
  if (a.type === "note") {
    check(
      validId(a.id) && s.fills.some((f) => f.id === a.id),
      "Select an existing fill.",
    );
    const note = reason(a.note);
    return {
      ...s,
      fills: s.fills.map((f) => (f.id === a.id ? { ...f, note } : f)),
    };
  }
  if (a.type === "cancel") return cancel(s, a.id);
  if (a.type === "check") return match(s, q, now);
  if (a.type === "submit") return submit(s, a, q, now);
  if (a.type === "trade") {
    const { units, side, symbol, id, reference, source } = a;
    check(
      validId(id) &&
        num(units, 1, 1e12) &&
        ["buy", "sell"].includes(side) &&
        typeof symbol === "string" &&
        Object.hasOwn(names, symbol) &&
        num(reference, 1, 1e13),
    );
    check(
      s.fills.length + (s.orders || []).filter(open).length < 1000,
      "Export your 1,000 fills before resetting the paper account.",
    );
    check(
      fresh(q, now) && q.symbol === symbol && q.source === source,
      "Quote expired or source changed. Refresh prices and retry.",
    );
    sameMarket(s, symbol, source);
    const buy = side === "buy",
      price = buy ? q.ask : q.bid;
    check(
      Math.abs(price - reference) * 200 <= reference,
      "Price moved over 0.5%. Review the new quote.",
    );
    check(
      units <= remaining(s.fills, q, side),
      "Quantity exceeds the best available level.",
    );
    const amount = gross(units, price),
      p = free(s, symbol);
    check(amount >= 1, "Trade value must reach one cent.");
    check(
      buy ? amount + fee(amount) <= p.cash : units <= p.units,
      buy ? "Insufficient paper cash." : "Sell only units you hold.",
    );
    return {
      ...s,
      fills: [
        ...s.fills,
        {
          id,
          symbol,
          side,
          units,
          px: price,
          source,
          at: now,
          quotedAt: q.at,
          reference,
          reviewed: reviewed(a, now),
          executed: snapshot(q),
          feeBps: 5,
          levelSize: buy ? q.buySize : q.sellSize,
          thesis: reason(a.thesis),
        },
      ],
    };
  }
  const m = a.month;
  check(validMonth(m));
  const months = { ...s.months },
    old = months[m];
  if (a.type === "clear") {
    delete months[m];
    return { ...s, months };
  }
  // Validate the complete month before publishing a single account revision.
  // IDs come from this process, never from the imported file.
  if (a.type === "restoreMonth") {
    check(!old, "This month already has a plan. Nothing was replaced.");
    const next = apply(s, {
      type: "plan",
      month: m,
      income: a.income,
      goal: a.goal,
      limits: a.limits,
    });
    for (const [key, max] of [
      ["expenses", 360],
      ["bills", 60],
    ]) {
      const rows = a[key];
      check(
        Array.isArray(rows) && rows.length <= max,
        "A month supports 360 total entries, including up to 60 unpaid bills.",
      );
      next.months[m][key] = rows.map((r) => {
        check(Array.isArray(r) && r.length === 3);
        return { id: crypto.randomUUID(), ...entry(r[0], r[1], r[2], m) };
      });
    }
    if (a.flow != null) next.months[m].flow = validateFlow(a.flow, m);
    check(
      a.expenses.length + a.bills.length <= 360,
      "Include at most 360 expenses and reservations in total.",
    );
    return next;
  }
  if (a.type === "plan") {
    const { income, goal, limits } = a;
    check(
      old || Object.keys(months).length < 36,
      "Remove an older month to add another.",
    );
    check(
      num(income, 1) &&
        num(goal) &&
        Array.isArray(limits) &&
        limits.length === kinds.length &&
        limits.every((n) => num(n)),
    );
    check(
      goal + limits.reduce((t, n) => t + n, 0) <= income,
      "Savings and category limits exceed income.",
    );
    months[m] = { ...old, income, goal, limits, expenses: old?.expenses || [] };
  } else {
    check(old, "Save this month’s plan first.");
    const bills = old.bills || [];
    if (a.type === "schedule") {
      months[m] = { ...old };
      if (a.flow == null) delete months[m].flow;
      else months[m].flow = validateFlow(a.flow, m);
    } else if (a.type === "pay" || a.type === "unbill") {
      const b = bills.find((b) => b.id === a.id);
      check(b, "Bill already removed or paid.");
      months[m] = { ...old, bills: bills.filter((b) => b.id !== a.id) };
      if (a.type === "pay") {
        const day = a.paidOn ?? b.day;
        const dest = typeof day === "string" && day.slice(0, 7);
        check(
          validMonth(dest) && months[dest],
          "Create a plan for the payment month first.",
        );
        const target = months[dest];
        check(
          target.expenses.length + (target.bills || []).length < 360,
          "Payment month is full. Choose another planned date.",
        );
        check(
          !target.expenses.some((e) => e.id === b.id) &&
            !target.bills?.some((e) => e.id === b.id),
          "Already recorded.",
        );
        const paid = { id: b.id, ...entry(day, b.kind, b.amount, dest) };
        // Keep the original reservation in the payment's revision. Neither
        // a client-supplied value nor an amendment may rewrite its baseline.
        // A different month owns a separate plan.
        if (dest === m) {
          const receipt = { day: b.day, amount: b.amount, kind: b.kind };
          if (old.flow) {
            const { low, gap } = project(m, old.flow, s.months, 90);
            receipt.low = { date: low.date, balance: low.balance };
            receipt.firstGap = gap?.date ?? null;
          }
          paid.reservation = receipt;
        }
        months[dest] = { ...target, expenses: [...target.expenses, paid] };
      }
    } else if (a.type === "amend") {
      check(validId(a.id) && ["bill", "expense"].includes(a.target));
      const patch = entry(a.day, a.kind, a.amount, m);
      const key = a.target === "bill" ? "bills" : "expenses";
      const rows = old[key] || [];
      check(
        rows.some((row) => row.id === a.id),
        "That item changed. Review the latest month.",
      );
      months[m] = {
        ...old,
        [key]: rows.map((row) =>
          row.id === a.id ? { ...row, ...patch } : row,
        ),
      };
    } else if (a.type === "expense" || a.type === "bill") {
      const { id, day, kind, amount } = a;
      check(validId(id));
      entry(day, kind, amount, m);
      check(
        !bills.some((b) => b.id === id) &&
          !old.expenses.some((e) => e.id === id) &&
          bills.length + old.expenses.length < 360 &&
          (a.type === "bill" ? bills.length < 60 : old.expenses.length < 300),
        "Check for a duplicate, 60 bills or 300 expenses.",
      );
      months[m] =
        a.type === "bill"
          ? { ...old, bills: [...bills, { id, day, kind, amount }] }
          : {
              ...old,
              expenses: [...old.expenses, { id, day, kind, amount }],
            };
    } else {
      check(
        a.type === "remove" &&
          validId(a.id) &&
          old.expenses.some((e) => e.id === a.id),
      );
      months[m] = {
        ...old,
        expenses: old.expenses.filter((e) => e.id !== a.id),
      };
    }
  }
  return { ...s, months };
}
