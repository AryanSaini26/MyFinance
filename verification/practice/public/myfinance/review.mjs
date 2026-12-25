import { cashKeys, validateFlow } from "./cashflow.mjs";
import { apply, blank, kinds, validMonth } from "./ledger.mjs";

// A deliberately narrow format. Parse only this app's own unquoted five-column
// export, never merchant descriptions or arbitrary bank statements.
const header = ["month", "type", "category", "date", "CAD"];
export function monthRows(month, plan) {
  const value = (cents) => (cents / 100).toFixed(2);
  const entries = (rows, type) =>
    rows.map(({ kind, day, amount }) => [
      month,
      type,
      kinds[kind],
      day,
      value(amount),
    ]);
  return [
    header,
    [month, "income", "", "", value(plan.income)],
    [month, "target", "", "", value(plan.goal)],
    ...plan.limits.map((cap, k) => [month, "limit", kinds[k], "", value(cap)]),
    ...(plan.flow
      ? [
          ...cashKeys.map((k) => [month, "flow", k, "", value(plan.flow[k])]),
          [month, "payday", "", plan.flow.payday, plan.flow.every],
          ...["rentDay", "saveDay"].map((k) => [
            month,
            "ordinal",
            k,
            "",
            plan.flow[k],
          ]),
        ]
      : []),
    ...entries(plan.bills || [], "reserved"),
    ...entries(plan.expenses, "expense"),
  ];
}

export function parseMonth(text) {
  if (text.length > 32768)
    throw Error("Use a MyFinance month export under 32 KB.");
  const lines = text
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  if (lines.shift() !== header.join(",") || !lines.length)
    throw Error(
      "Choose an unmodified MyFinance budget CSV. For a bank CSV, save a guest plan and choose Compare a bank CSV.",
    );
  const month = lines[0].split(",")[0];
  const data = {
    type: "restoreMonth",
    month,
    limits: Array(kinds.length).fill(null),
    bills: [],
    expenses: [],
  };
  for (const [i, line] of lines.entries()) {
    const row = line.split(",");
    const [m, type, category, day, dollars] = row;
    const invalid = () => {
      throw Error(
        "Check row " +
          (i + 2) +
          ". Use one month and the original column order.",
      );
    };
    if (
      m !== month ||
      !validMonth(m) ||
      row.length !== 5 ||
      !/^\d{1,8}(\.\d{1,2})?$/.test(
        dollars.replace(
          type === "flow" && category === "opening" ? /^-/ : /^$/,
          "",
        ),
      )
    )
      invalid();
    const amount = Math.round(Number(dollars) * 100);
    if (["flow", "payday", "ordinal"].includes(type)) {
      data.flow ??= {};
      const k = type === "payday" ? "payday" : category;
      if (Object.hasOwn(data.flow, k)) invalid();
      if (type === "payday" && !category && /^\d+$/.test(dollars)) {
        data.flow.payday = day;
        data.flow.every = Number(dollars);
      } else if (
        type === "ordinal" &&
        !day &&
        ["rentDay", "saveDay"].includes(k) &&
        /^\d+$/.test(dollars)
      )
        data.flow[k] = Number(dollars);
      else if (type === "flow" && !day && cashKeys.includes(k))
        data.flow[k] = amount;
      else invalid();
      continue;
    }
    const kind = kinds.indexOf(category);
    if (type === "income" || type === "target") {
      const key = type === "income" ? "income" : "goal";
      if (category || day || data[key] !== undefined) invalid();
      data[key] = amount;
    } else if (type === "limit") {
      if (kind < 0 || day || data.limits[kind] !== null) invalid();
      data.limits[kind] = amount;
    } else if (type === "reserved" || type === "expense") {
      if (kind < 0 || !day || amount <= 0) invalid();
      data[type === "expense" ? "expenses" : "bills"].push([day, kind, amount]);
    } else invalid();
  }
  if (data.limits.includes(null) || data.income == null || data.goal == null)
    throw Error("Include income, savings target and all six category limits.");
  // Preview and worker share calendar, count, budget and integer validation.
  const preview = apply(blank(), data).months[month];
  return { data, preview };
}

export function breakdown(plan) {
  const categories = plan.limits.map((limit) => ({
    limit,
    spent: 0,
    reserved: 0,
  }));
  for (const row of plan.expenses) categories[row.kind].spent += row.amount;
  for (const row of plan.bills || [])
    categories[row.kind].reserved += row.amount;
  return categories.map((c) => ({
    ...c,
    left: c.limit - c.spent - c.reserved,
  }));
}

// Narrow the activity list only after computing cost basis from the entire
// ledger. The sale can be in this interval while the purchase is outside it.
export function reviewTrades(rows, orders, asset, days, now = Date.now()) {
  const since = days ? now - days * 86400000 : -Infinity;
  const included = (r, time) =>
    (!asset || r.symbol === asset) && time >= since && time <= now;
  const fills = rows.filter((r) => included(r, r.at));
  const placed = orders.filter((r) => included(r, r.created));
  let pnl = 0,
    fees = 0,
    sells = 0,
    wins = 0;
  const series = [0];
  for (const row of fills) {
    fees += row.fee;
    if (row.side !== "sell") continue;
    sells++;
    if (row.pnl > 0) wins++;
    pnl += row.pnl;
    series.push(pnl);
  }
  return { fills, placed, pnl, fees, sells, wins, series };
}

export function orderRows(orders) {
  const dec = (n) => (n ? n / 1e6 : "");
  return [
    [
      "created_utc",
      "expires_utc",
      "symbol",
      "side",
      "order_type",
      "units",
      "limit_usd",
      "stop_usd",
      "status",
      "venue",
      "order_id",
    ],
    ...orders.map((o) => [
      new Date(o.created).toISOString(),
      new Date(o.expires).toISOString(),
      o.symbol,
      o.side,
      o.kind,
      dec(o.units),
      dec(o.limit),
      dec(o.stop),
      o.status,
      o.source,
      o.id,
    ]),
  ];
}

// Resolve uncertain writes with a read. Never re-send a financial action on a
// timeout. Only report success for the exact item, or an identical saved plan.
export function reflected(state, action) {
  const m = state.months[action.month];
  const same = (row) =>
    row.id === action.id &&
    ["amount", "day", "kind"].every((k) => row[k] === action[k]);
  const samePlan = () =>
    !!m &&
    m.income === action.income &&
    m.goal === action.goal &&
    m.limits.length === action.limits.length &&
    m.limits.every((v, i) => v === action.limits[i]);
  const sameFlow = () => {
    if (!m) return false;
    if (!m.flow || !action.flow) return !m.flow && !action.flow;
    return Object.entries(validateFlow(action.flow, action.month)).every(
      ([k, v]) => m.flow[k] === v,
    );
  };
  switch (action.type) {
    case "plan":
      return samePlan();
    case "restoreMonth":
      // The worker generates new IDs. Compare the ordered CSV entries,
      // including repeated purchases and their exact amounts in cents.
      return samePlan() && sameFlow() && ["expenses", "bills"].every((key) => {
        const rows = m[key] || [];
        return rows.length === action[key].length && rows.every((row, i) => {
          const [day, kind, amount] = action[key][i];
          return row.day === day && row.kind === kind && row.amount === amount;
        });
      });
    case "expense":
      return !!m?.expenses.some(same);
    case "bill":
      return !!m?.bills?.some(same);
    case "amend":
      return !!m?.[action.target === "bill" ? "bills" : "expenses"]?.some(same);
    case "pay":
      return !!state.months[
        action.paidOn?.slice(0, 7) || action.month
      ]?.expenses.some(
        (row) =>
          row.id === action.id && (!action.paidOn || row.day === action.paidOn),
      );
    case "schedule":
      return sameFlow();
    case "note":
      return state.fills.some(
        (f) => f.id === action.id && f.note === action.note.trim(),
      );
    case "trade":
      return state.fills.some((row) => row.id === action.id);
    case "submit":
      return !!state.orders?.some((row) => row.id === action.id);
    case "cancel":
      return !!state.orders?.some(
        (row) => row.id === action.id && row.status === "cancelled",
      );
    default:
      return false;
  }
}
