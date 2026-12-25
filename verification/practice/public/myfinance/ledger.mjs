export const names = {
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
export const venues = ["Hyperliquid", "Kraken"];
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
  check(book?.coin === symbol);
  const [[b], [a]] = book.levels;
  return quote(symbol, venues[0], book.time, b.px, a.px, b.sz, a.sz);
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
const validId = (id) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
export const duplicate = (s, a) =>
  a?.type === "trade"
    ? s.fills.some((f) => f.id === a.id)
    : a?.type === "expense" &&
      validMonth(a.month) &&
      s.months[a.month]?.expenses.some((e) => e.id === a.id);
export function apply(s, a, q, now = Date.now()) {
  check(a && typeof a === "object");
  if (duplicate(s, a)) return s;
  if (a.type === "reset") return { ...s, fills: [] };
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
      s.fills.length < 1000,
      "Export your 1,000 fills before resetting the paper account.",
    );
    check(
      fresh(q, now) && q.symbol === symbol && q.source === source,
      "Quote expired or source changed. Refresh prices and retry.",
    );
    const buy = side === "buy",
      price = buy ? q.ask : q.bid;
    check(
      Math.abs(price - reference) * 200 <= reference,
      "Price moved over 0.5%. Review the new quote.",
    );
    check(
      units <= (buy ? q.buySize : q.sellSize),
      "Quantity exceeds the best available level.",
    );
    const amount = gross(units, price),
      p = portfolio(s.fills);
    check(amount >= 1, "Trade value must reach one cent.");
    check(
      buy ? amount + fee(amount) <= p.cash : units <= p.holdings[symbol].units,
      buy ? "Insufficient paper cash." : "Sell only units you hold.",
    );
    return {
      ...s,
      fills: [
        ...s.fills,
        { id, symbol, side, units, px: price, source, at: now, quotedAt: q.at },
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
    months[m] = { income, goal, limits, expenses: old?.expenses || [] };
  } else {
    check(old, "Save this month’s plan first.");
    if (a.type === "expense") {
      const { id, day, kind, amount } = a;
      check(
        validId(id) &&
          num(kind, 0, kinds.length - 1) &&
          num(amount, 1) &&
          typeof day === "string" &&
          day.length === 10 &&
          day.startsWith(m + "-") &&
          Number.isFinite(Date.parse(day)) &&
          new Date(day).toISOString().slice(0, 10) === day,
        "Enter an amount and a date in this month.",
      );
      check(
        old.expenses.length < 300,
        "This month has reached its 300 entry limit.",
      );
      months[m] = {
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
  return { months, fills: s.fills };
}
