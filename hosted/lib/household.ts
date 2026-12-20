import {
  adjust,
  blank,
  reconcile,
  balance,
  checkPeriod,
  type Entry,
  type Feed,
} from "./bank";
import { payDay, performance, reconcileCalendar, shiftDay } from "./close";
import { deriveBudget } from "./ledger-plan";
import { cents, decimal, type GoalInput } from "./goal-plan";
import { factor, solveWealth, type WealthInput } from "./wealth-plan";
import { minimumSalary } from "./planning";
import type { Timeline } from "./timeline";

export const phases = [
  "January",
  "February",
  "March preview",
  "Settlement",
  "Correction",
  "Redelivery",
];
const starts = ["2027-01", "2027-02", "2027-03"];
const ends = ["2027-01-31", "2027-02-28", "2027-03-31"];
const opening = [2500, 1000, 0],
  names = ["Chequing", "Savings", "Broker deposits"];
// Independent statement fixtures. These values never come from the ledger.
const closings = [
  [3700, 1500, 600],
  [4892, 2000, 1200],
  [5964, 2500, 1800],
];
const roster = [
  ["rent", "Rent", 1, -1850, "Housing"],
  ["pay1", "Payroll", 7, 2750, "Income"],
  ["pass", "Transit", 8, -145, "Travel"],
  ["energy", "Hydro", 10, -135, "Utilities"],
  ["grocer", "Orchard Market", 12, -450, "Groceries"],
  ["phone", "Phone", 14, -60, "Utilities"],
  ["pay2", "Payroll", 21, 2750, "Income"],
  ["dine", "Dining", 22, -240, "Dining"],
  ["gym", "Gym", 23, -20, "Health"],
  ["study", "Tuition", 24, -300, "Education"],
] as const;
function entry(
  m: number,
  id: string,
  day: number,
  memo: string,
  amount: number,
  category: string,
  account = 0,
): Entry {
  return {
    id: m + "-" + id,
    day: starts[m] + "-" + String(day).padStart(2, "0"),
    account: names[account],
    memo,
    amount: String(amount),
    category,
    pending: false,
  };
}
const closingFix: Feed = {
  items: [entry(2, "rent", 1, "Rent", -1900, "Housing")],
  removed: ["2-error"],
};
function feed(m: number): Feed {
  if (m >= 4) return closingFix;
  if (m === 3)
    return {
      items: [
        {
          ...entry(
            2,
            "posted",
            13,
            "Orchard Market POS 401",
            -520,
            "Groceries",
          ),
          prior: "2-grocer",
        },
      ],
      removed: ["2-grocer"],
    };
  const items = roster.map(([id, name, d, value, type]) => {
    const r = entry(m, id, d, name, value, type);
    if (id.startsWith("pay")) r.day = payDay(r.day, ["2027-03-19"]);
    if (id === "gym" && m > 0) r.amount = "-28";
    if (id === "grocer" && m === 2) {
      r.pending = true;
      r.amount = "-480";
    }
    return r;
  });
  for (const [i, amount] of [
    [1, 500],
    [2, 600],
  ]) {
    items.push(
      entry(m, "out" + i, 25, names[i], -amount, "Transfer"),
      entry(m, "in" + i, 25, names[i], amount, "Transfer", i),
    );
  }
  if (m === 2)
    items.push(entry(2, "error", 15, "Duplicate service fee", -35, "Fees"));
  return { items, removed: [] };
}

export function replay(at: number) {
  if (!Number.isInteger(at) || at < 0 || at >= phases.length)
    throw Error("Unknown statement date");
  let book = blank();
  const history: {
    label: string;
    summary: string;
    notes: string[];
    net: string;
    rows: number;
  }[] = [];
  for (let i = 0; i <= at; i++) {
    const batch = reconcile(book, feed(i));
    book = batch.book;
    if (i < 3)
      for (const account of [1, 2]) {
        const uid = (key: string) =>
          book.rows.find((r) => r.id === i + "-" + key + account)!.uid;
        book = adjust(book, uid("out"), "pair", uid("in"));
      }
    const date = shiftDay(ends[Math.min(i, 2)], 1);
    const b = deriveBudget(book, { months: 1, partial: false }, date).budget;
    if (!b) throw Error("Cannot reconcile demonstration ledger");
    history.push({
      label: phases[i],
      summary: batch.summary,
      notes: batch.notes,
      net: b.net,
      rows: book.rows.length,
    });
  }
  const m = Math.min(at, 2),
    end = ends[m];
  const checks = names.map((account, j) => {
    const p = {
      account,
      from: starts[m] + "-01",
      to: end,
      opening: String(m ? closings[m - 1][j] : opening[j]),
      closing: String(closings[m][j]),
    };
    const result = balance(
      book.rows,
      account,
      p.opening,
      p.closing,
      p.from,
      p.to,
    );
    if (cents(result.difference) === 0n) book = checkPeriod(book, p);
    return { ...p, ...result };
  });
  const cleared = checks.every((x) => cents(x.difference) === 0n);
  const published = cleared ? m : m - 1;
  const window = deriveBudget(
    book,
    { months: 3, partial: false },
    shiftDay(ends[published], 1),
  ).budget!;
  const accountCash = checks
    .slice(0, 2)
    .reduce((a, x) => a + cents(x.expected), 0n);
  const accountFree = cents(checks[1].expected);
  // Apply the same dollar at most once, by priority. Never treat transfers as income.
  let pool = accountFree;
  const goals: GoalInput[] = [
    ["Reserve", "2000", "2027-06"],
    ["Move", "3000", "2027-09"],
  ].map(([name, target, due_month]) => {
    const saved = pool < cents(target) ? pool : cents(target);
    pool -= saved;
    return { name, target, due_month, saved: decimal(saved), id: name };
  });
  const events: Timeline["events"] = roster.flatMap(([id, name, d, value]) =>
    starts.slice(0, m + 1).map((s) => {
      const date = s + "-" + String(d).padStart(2, "0");
      return {
        name,
        from: 0,
        to: null,
        every: "Once" as const,
        delay: 0,
        amount: String(value),
        date: id.startsWith("pay") ? payDay(date, ["2027-03-19"]) : date,
      };
    }),
  );
  const schedule = reconcileCalendar(
    {
      start: "2027-01-01",
      days: 90,
      accounts: [
        { name: names[0], balance: "2500", asOf: "2027-01-01", buffer: "1000" },
      ],
      events,
    },
    book,
    end,
  );
  const marks = ends
    .slice(0, m + 1)
    .map((day, i) => ({
      day,
      value: String([26100, 26300, 27600][i]),
      flow: decimal(
        book.rows
          .filter(
            (x) =>
              x.paired && x.account === names[2] && x.day.startsWith(starts[i]),
          )
          .reduce((a, x) => a + cents(x.amount), 0n),
      ),
    }));
  const portfolio = performance("25000", marks);
  const cashPath = [] as { day: string; cash: number }[];
  let cash = 250000n;
  for (let d = "2027-01-01"; d <= end; d = shiftDay(d, 1)) {
    for (const row of book.rows)
      if (row.account === names[0] && !row.pending && row.day === d)
        cash += cents(row.amount);
    cashPath.push({ day: d, cash: Number(cash) / 100 });
  }
  const low = cashPath.reduce((a, b) => (b.cash < a.cash ? b : a));
  return {
    at,
    m,
    end,
    book,
    history,
    window,
    published: ends[published],
    cleared,
    checks,
    goals,
    schedule,
    portfolio,
    cashPath,
    low,
    cash: decimal(accountCash),
    worth: decimal(accountCash + cents(portfolio.value)),
  };
}
export type Household = ReturnType<typeof replay>;
export type Levers = {
  years: number;
  target: number;
  raise: number;
  rent: number;
  gap: boolean;
  loss: boolean;
  move: boolean;
};
export const defaults: Levers = {
  years: 20,
  target: 1000000,
  raise: 0,
  rent: 0,
  gap: false,
  loss: false,
  move: false,
};
export function planFor(h: Household, v: Levers) {
  const start = shiftDay(h.end, 1).slice(0, 7);
  const p: WealthInput = {
    currency: "CAD",
    start,
    years: v.years,
    target: String(v.target),
    invested: h.portfolio.value,
    takeHome: decimal(cents(h.window.takeHome) + BigInt(v.raise) * 100n),
    expenses: decimal(cents(h.window.expenses) + BigInt(v.rent) * 100n),
    returnBps: 500,
    inflationBps: 0,
    includeGoals: true,
    cost: "0",
    costMonth: 1,
  };
  const r = solveWealth(p, h.goals);
  const gross = minimumSalary(Number(r.annual));
  const available = Number(p.takeHome) - Number(p.expenses);
  return { p, r, gross, available };
}
// A deterministic stress test. Compare the same inputs and shock dates at
// every candidate budget.
export function stress(h: Household, v: Levers) {
  const { p } = planFor(h, v);
  const income = cents(p.takeHome),
    spend = cents(p.expenses),
    target = cents(p.target);
  const months = 12 * v.years,
    growth = factor(p.returnBps),
    scale = 1000000000000n;
  const timeline = Array.from({ length: months }, (_, i) => {
    const stamp = new Date(p.start + "-01T00:00:00Z");
    stamp.setUTCMonth(stamp.getUTCMonth() + i);
    const label = stamp.toISOString().slice(0, 7);
    const due = h.goals
      .filter((g) => g.due_month === label)
      .reduce((s, g) => s + cents(g.target) - cents(g.saved), 0n);
    return { label, due };
  });
  function run(extra: bigint, armed: boolean) {
    let invested = cents(p.invested),
      reserve = 0n,
      first = "",
      draw = 0n;
    const path = [Number(invested) / 100];
    // Match the planner's month-end reserve policy. Surprise events are not
    // assumed known when deciding how much to keep liquid.
    const need = Array<bigint>(months + 1).fill(0n);
    for (let i = months - 1; i >= 0; i--) {
      const n = need[i + 1] + timeline[i].due - income - extra + spend;
      need[i] = n > 0n ? n : 0n;
    }
    for (let i = 0; i < months; i++) {
      const event = timeline[i];
      const delta =
        (armed && v.gap && i < 2 ? 0n : income) +
        extra -
        spend -
        (armed && v.move && i === 2 ? 350000n : 0n);
      reserve += delta - event.due;
      invested = (invested * growth + scale / 2n) / scale;
      if (armed && v.loss && (i === 5 || i === months - 13))
        invested = (invested * 80n + 50n) / 100n;
      if (reserve > need[i + 1]) {
        invested += reserve - need[i + 1];
        reserve = need[i + 1];
      }
      if (reserve < 0n && !first) first = event.label;
      if (reserve < 0n) {
        if (-reserve > draw) draw = -reserve;
      }

      if ((i + 1) % 12 === 0) path.push(Number(invested) / 100);
    }
    return {
      first,
      short: decimal(draw),
      end: decimal(invested),
      path,
      met: !first && invested >= target,
    };
  }
  const base = run(0n, false),
    hit = run(0n, true);
  let lo = 0n,
    hi = 10000n;
  while (!run(hi, true).met) hi *= 2n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    if (run(mid, true).met) hi = mid;
    else lo = mid + 1n;
  }
  return {
    base,
    hit,
    extra: decimal(lo),
    previousFails: lo === 0n || !run(lo - 1n, true).met,
  };
}
