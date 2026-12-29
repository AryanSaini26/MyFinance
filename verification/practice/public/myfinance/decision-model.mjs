// All costs are integer CAD cents. Only the independent paper replay uses USD.
// Rate snapshot and eligibility assumptions: docs/DECISION_REPLAY.md.
import { dateAt, dayOK } from "./cashflow.mjs";
import { parseBank } from "./bank-file.mjs";
import { replay } from "./replay.mjs";
import { trendChoices } from "./closes.mjs";

export const fares = Object.freeze({
  brampton: 355,
  contactless: 475,
  week: 3950,
  monthly: 14850,
  loyalty: 12,
  ttc: 330,
  cap: 47,
  capStarts: "2026-09",
});
function requireValue(condition, message) {
  if (!condition) throw Error(message);
}
function checkShape(obj, keys) {
  requireValue(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      keys.length === Object.keys(obj).length &&
      keys.every((k) => Object.hasOwn(obj, k)),
    "Unexpected plan fields. Choose an unmodified plan file.",
  );
}
const sum = (rows, fn) => rows.reduce((n, row) => n + fn(row), 0);
const monthStart = (month) => {
  requireValue(
    typeof month === "string" && dayOK(month + "-01") && month >= "2026-03",
    "Choose a month from March 2026 through December 2099.",
  );
  return month + "-01";
};
export const weekday = (date) => (new Date(date).getUTCDay() + 6) % 7;
export function monthDates(month) {
  const from = monthStart(month);
  return Array.from({ length: 31 }, (_, i) => dateAt(from, i)).filter((d) => d.startsWith(month));
}
export function sampleFare(variant = "commute", month = "2026-10") {
  const local = variant === "monthly" || variant === "weekly";
  if (local) month = "2026-06";
  const counts = variant === "monthly" ? [6, 6, 5, 5] : [6, 6, 6, 4];
  const days = monthDates(month).flatMap((d, i) =>
    (local ? weekday(d) < (counts[Math.floor(i / 7)] || 0) : weekday(d) < 5) ? [i + 1] : [],
  );
  return { month, days, out: "B", back: local ? "B" : "T", method: "presto" };
}
// Each travel date has up to two independent paid starts. The first boarding
// sets the fare. A qualifying free connection never earns a loyalty credit.
// No travel outside the selected month. Partial weeks have zero other starts.
export function compareFares(input) {
  checkShape(input, ["month", "days", "out", "back", "method"]);
  const { month, days, out, back, method } = input;
  const dates = monthDates(month);
  requireValue(
    Array.isArray(days) &&
      days.length <= dates.length &&
      days.every((n, i) => Number.isInteger(n) && n > (days[i - 1] || 0) && n <= dates.length),
    "Use each valid travel date once, in order.",
  );
  requireValue(["presto", "bank"].includes(method), "Choose a supported payment method.");
  requireValue(
    [out, back].every((x) => ["B", "T", "-"].includes(x)) && (out !== "-" || back !== "-"),
    "Select at least one journey per day.",
  );
  const starts = [out, back];
  const weekList = new Map();
  for (const n of days) {
    const date = dates[n - 1];
    const monday = dateAt(date, -weekday(date));
    if (!weekList.has(monday)) weekList.set(monday, { monday, count: 0, days: [] });
    const w = weekList.get(monday);
    w.days.push(date);
    w.count += starts.filter((x) => x === "B").length;
  }
  const weeks = Array.from(weekList.values(), (w) => {
    const rides = Math.min(fares.loyalty, w.count);
    const pay = fares.brampton * rides;
    return { ...w, rides, pay, best: Math.min(pay, fares.week), pass: pay > fares.week };
  });
  const ttcStarts = days.length * starts.filter((x) => x === "T").length;
  const ttcPaid = month < fares.capStarts ? ttcStarts : Math.min(ttcStarts, fares.cap);
  const ttc = ttcPaid * fares.ttc;
  const bt = sum(weeks, (w) => w.pay);
  const btStarts = sum(weeks, (w) => w.count);
  const btPaid = sum(weeks, (w) => w.rides);
  const contactless = btStarts * fares.contactless + ttc;
  const passes = weeks.filter((w) => w.pass).length;
  const options = [
    { id: "pay", name: "PRESTO balance", cost: bt + ttc },
    ...(passes ? [{ id: "mix", name: "Weekly mix", cost: sum(weeks, (w) => w.best) + ttc }] : []),
    { id: "pass", name: "Brampton monthly", cost: fares.monthly + ttc },
    { id: "bank", name: "Debit or credit", cost: contactless },
  ];
  const baseline = method === "bank" ? "bank" : "pay";
  // Prefer the existing method on a tie.
  if (baseline === "bank") options.unshift(options.pop());
  return {
    options,
    baseline,
    weeks,
    passes,
    bt,
    btStarts,
    btPaid,
    ttcStarts,
    ttcPaid,
    ttc,
    monthEnd: dates.at(-1),
    days: days.length,
  };
}
function amount(value, label, limit = 99999999999) {
  const error = label + " needs a non-negative number with up to two decimal places.";
  requireValue(typeof value === "string" && /^\d{1,9}(?:\.\d{1,2})?$/.test(value), error);
  const [whole, cents = ""] = value.split(".");
  const n = Number(whole) * 100 + Number(cents.padEnd(2, "0"));
  requireValue(n <= limit, label + " cannot exceed " + limit / 100 + ".");
  return n;
}
function count(value, label, low, high) {
  requireValue(
    typeof value === "string" &&
      /^\d{1,4}$/.test(value) &&
      Number(value) >= low &&
      Number(value) <= high,
    label + " must be a whole number from " + low + " to " + high + ".",
  );
  return Number(value);
}
// Sum and product bounds keep all intermediate calculations safe integers.
// Rounded once per modeled fee/reward, with half a cent rounded up.
const charge = (cents, bps) => Math.floor((cents * bps + 5000) / 10000);
export const examples = {
  subscriptions: { monthly: "15.99", annual: "149", months: "10", activation: "0" },
  cards: { spend: "18000", basic: "1", premium: "2", limit: "20000", fee: "139" },
  investing: {
    assets: "24000",
    trades: "12",
    transfer: "150",
    converted: "5000",
    currentFee: "5",
    currentRate: "0.6",
    currentFx: "1.5",
    newFee: "0",
    newRate: "0.2",
    newFx: "0.5",
  },
};
function recurring(kind, raw) {
  requireValue(Object.hasOwn(examples, kind), "Unknown plan type.");
  checkShape(raw, Object.keys(examples[kind]));
  const money = (key, label) => amount(raw[key], label);
  const percent = (key, label) => amount(raw[key], label, 10000);
  if (kind === "subscriptions") {
    const monthly = money("monthly", "Monthly price");
    const annual = money("annual", "Annual price");
    const start = money("activation", "Start fee");
    const months = count(raw.months, "Months of use", 1, 12);
    return {
      options: [
        { id: "monthly", name: "Pay monthly", cost: months * monthly + start },
        { id: "annual", name: "Prepay the year", cost: annual },
      ],
      months,
      monthly,
      annual,
      start,
      firstBetter: Array.from({ length: 12 }, (_, i) => i + 1).find((n) => monthly * n + start > annual),
    };
  }
  if (kind === "cards") {
    const spend = money("spend", "Annual spend");
    const limit = money("limit", "Rewardable spend cap");
    const fee = money("fee", "Annual fee");
    const basic = percent("basic", "No-fee rate");
    const premium = percent("premium", "Paid rate");
    const freeRewards = charge(spend, basic);
    const paidRewards = charge(Math.min(limit, spend), premium);
    return {
      options: [
        { id: "free", name: "No-fee card", cost: -freeRewards },
        { id: "paid", name: "Paid card", cost: fee - paidRewards },
      ],
      paidRewards,
      freeRewards,
      fee,
      uncovered: Math.max(0, spend - limit),
    };
  }
  const balance = money("assets", "Average balance");
  const converted = money("converted", "Currency conversions");
  const trades = count(raw.trades, "Orders", 0, 9999);
  const options = ["current", "new"].map((id, i) => {
    const commissions = trades * money(id + "Fee", "Commission");
    const management = charge(balance, percent(id + "Rate", "Annual cost"));
    const fx = charge(converted, percent(id + "Fx", "Currency fee"));
    const transfer = i ? money("transfer", "Transfer cost") : 0;
    const ongoing = commissions + management + fx;
    return {
      id,
      name: i ? "Switch" : "Stay",
      cost: ongoing + transfer,
      commissions,
      management,
      fx,
      transfer,
      ongoing,
    };
  });
  return { options, later: options[0].ongoing - options[1].ongoing };
}
export function estimate(kind, input) {
  const result = kind === "transit" ? compareFares(input) : recurring(kind, input);
  const ranking = result.options.slice().sort((a, b) => a.cost - b.cost);
  const [best, second] = ranking;
  return { ...result, best, second, ranking, gap: second.cost - best.cost };
}
const schema = "myfinance.decision.2026-12.v1";
// Persist the assumptions and selected option only. Recompute every derived
// amount on read. Never serialize bank rows, account state or internal keys.
export function encodePlan(kind, input, choice) {
  const result = estimate(kind, input);
  requireValue(kind !== "transit" || result.days > 0, "Choose travel days first.");
  requireValue(
    result.options.some((x) => x.id === choice),
    "Select an available option.",
  );
  return JSON.stringify({ schema, kind, input, choice });
}
export function openPlan(body, kind) {
  requireValue(typeof body === "string" && body.length <= 8192, "Choose a plan under 8 KB.");
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw Error("Choose a MyFinance plan JSON file.");
  }
  checkShape(data, ["schema", "kind", "input", "choice"]);
  requireValue(
    data.schema === schema && typeof kind === "string" && data.kind === kind,
    "Open the original plan type and choose its saved file.",
  );
  return JSON.parse(encodePlan(data.kind, data.input, data.choice));
}
// Statement postings can be delayed, grouped, or unrelated. The user must
// attribute a row to the plan. Unconfirmed credits lower the minimum, and
// unconfirmed charges raise the maximum. This bounds supplied rows only.
export function bankRows(body) {
  const { entries } = parseBank(body);
  const rows = entries
    .filter((e) => !e.pending && e.unit === "CAD" && e.amount !== 0)
    .map(({ line, day, amount }) => ({
      line,
      posted: day,
      cost: -amount,
      scope: "unknown",
      service: "",
    }));
  requireValue(
    rows.length && rows.length <= 200,
    "Choose a file with 1 to 200 posted, nonzero CAD rows for review.",
  );
  return { rows, ignored: entries.length - rows.length };
}
export function reconcilePlan(plan, rows) {
  const { kind, input, choice } = plan;
  const option = estimate(kind, input).options.find((o) => o.id === choice);
  requireValue(option, "Choose a plan first.");
  requireValue(Array.isArray(rows) && rows.length > 0 && rows.length <= 200, "Choose rows for review.");
  let low = 0,
    high = 0,
    unresolved = 0,
    included = 0;
  for (const { posted, cost, scope, service } of rows) {
    requireValue(
      dayOK(posted) &&
        Number.isSafeInteger(cost) &&
        Math.abs(cost) <= 99999999999 &&
        cost !== 0 &&
        ["unknown", "include", "ignore"].includes(scope),
      "Check each posting date, amount and selection.",
    );
    if (scope === "ignore") continue;
    if (scope === "unknown") {
      low += Math.min(0, cost);
      high += Math.max(0, cost);
      unresolved++;
    } else {
      requireValue(!service || dayOK(service), "Choose a valid service date.");
      if (kind === "transit" && service)
        requireValue(
          service.startsWith(input.month + "-"),
          "The service date is outside this plan. Exclude the posting or check the date.",
        );
      included++;
      low += cost;
      high += cost;
    }
  }
  return {
    low,
    high,
    unresolved,
    included,
    planned: option.cost,
    deltaLow: low - option.cost,
    deltaHigh: high - option.cost,
  };
}
// Compare only completed decisions. Each alternative reruns the same series
// with the same execution timing and charged costs, never future decisions.
export function paperChoices({ state, series }, fee) {
  const [steps, mask] = state;
  requireValue(
    steps >= 1 && Array.isArray(series) && series.length >= 84 + 20 * steps,
    "Complete a replay decision first.",
  );
  const selected = replay([steps, mask, fee], series);
  const trend = replay([steps, trendChoices(series, steps), fee], series);
  const cash = 1000000;
  const flips = selected.history.map((row, i) => {
    const alt = replay([steps, mask ^ (1 << i), fee], series);
    return {
      ...row,
      alternative: alt.account,
      invested: !(mask & (1 << i)),
      delta: alt.account - selected.account,
    };
  });
  return { selected, trend, cash, flips };
}
