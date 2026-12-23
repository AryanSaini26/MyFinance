import { cents, decimal } from "./goal-plan";
import { date, money } from "./validation";
export const template = "id,date,account,description,amount,category,status";
export const sampleStatement = [
  template,
  ...["10", "11", "12"].flatMap((m, i) => [
    "p" + m + ",2026-" + m + "-01,Everyday,Payroll,5800,Income,posted",
    "r" + m + ",2026-" + m + "-03,Everyday,Apartment,-1800,Housing,posted",
    "n" + m + ",2026-" + m + "-12,Everyday,Streambox,-18,Subscriptions,posted",
    "g" +
      m +
      ",2026-" +
      m +
      "-15,Everyday,Fresh Market,-" +
      [485, 550, 631][i] +
      ",Groceries,posted",
    "d" +
      m +
      ",2026-" +
      m +
      "-24,Everyday,Cafe,-" +
      [55, 72, 120][i] +
      ",Dining,posted",
    "t" +
      m +
      ",2026-" +
      m +
      "-26,Everyday,Move to savings,-500,Transfer,posted",
    "s" + m + ",2026-" + m + "-26,Savings,From everyday,500,Transfer,posted",
  ]),
  "a12,2026-12-30,Everyday,Online store,-120,Shopping,pending",
].join("\n");
export function csv(line: string) {
  const out: string[] = [];
  let cell = "",
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += c;
        i++;
      } else quoted = !quoted;
    } else if (!quoted && c === ",") {
      out.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  if (quoted) throw Error("Unclosed quote. Use one line per entry.");
  return [...out, cell.trim()];
}
function lines(s: string) {
  const rows = s.trim() ? s.trim().split(/\r?\n/) : [];
  if (rows.length > 5001 || s.length > 512000)
    throw Error("Use up to 5,000 entries and 500 KB.");
  return rows;
}
const valid = (x: string) => x?.length > 0 && x.length <= 100;
function parts(s: string) {
  return s.split("|").map((l) => {
    const [name, amount, ...extra] = l.split(":").map((v) => v.trim());
    if (
      !valid(name) ||
      extra.length ||
      !money.safeParse(amount).success ||
      cents(amount) <= 0n ||
      name.toLowerCase() === "transfer"
    )
      throw Error(
        "Use positive category amounts, for example Food:60|Home:40.",
      );
    return { name, amount: cents(amount) };
  });
}
function week(d: string) {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
export function statement(s: string, ruleText: string, budgetText: string) {
  const data = lines(s);
  if (data.shift()?.toLowerCase() !== template || !data.length)
    throw Error("Use the header shown and at least one row.");
  const rules = lines(ruleText).map((l, i) => {
    const [match, name, ...extra] = csv(l);
    if (
      !valid(match) ||
      !valid(name) ||
      extra.length ||
      name.includes(":") ||
      name.toLowerCase() === "transfer"
    )
      throw Error("Check merchant rule " + (i + 1));
    return { match: match.toLowerCase(), name };
  });
  const seen = new Map<string, string>();
  let skipped = 0;
  const rows = data
    .flatMap((l, i) => {
      const [
        id,
        day,
        account,
        description,
        amount,
        category,
        status,
        ...extra
      ] = csv(l);
      const err = () =>
        Error(
          "Check row " +
            (i + 2) +
            ". Use a unique ID, date, account, merchant, signed amount, category and posted or pending.",
        );
      if (
        extra.length ||
        ![id, account, description].every(valid) ||
        !date.safeParse(day).success ||
        !money.safeParse(amount).success ||
        !cents(amount) ||
        !(status === "posted" || status === "pending") ||
        category.length > 500
      )
        throw err();
      const key = JSON.stringify([account, id]);
      if (seen.has(key)) {
        if (seen.get(key) !== l)
          throw Error(
            "Conflicting entry at row " +
              (i + 2) +
              ". Resolve it before loading.",
          );
        skipped++;
        return [];
      }
      seen.set(key, l);
      const rule = rules.find((r) =>
        description.toLowerCase().includes(r.match),
      );
      const name =
        category || rule?.name || (cents(amount) > 0n ? "Income" : "Other");
      const split = name.includes(":")
        ? parts(name)
        : [{ name, amount: -cents(amount) }];
      if (split.reduce((v, x) => v + x.amount, 0n) !== -cents(amount))
        throw Error("Split must equal the debit at row " + (i + 2));
      return [
        {
          id: key,
          account_id: account,
          date: day,
          description,
          amount,
          pending: status === "pending",
          category_id: name.toLowerCase() === "transfer" ? "transfer" : name,
          split,
          reason: category
            ? "Statement"
            : rule
              ? "Rule · " + rule.match
              : "Default",
        },
      ];
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const included = rows.filter(
    (r) => !r.pending && r.category_id !== "transfer",
  );
  if (!included.length)
    throw Error("Include at least one posted non-transfer entry.");
  const totals = (pick: (s: string) => string) => {
    const groups = new Map<
      string,
      {
        income: bigint;
        expenses: bigint;
        count: number;
        spent: Map<string, bigint>;
      }
    >();
    for (const row of included) {
      const key = pick(row.date);
      const g = groups.get(key) ?? {
        income: 0n,
        expenses: 0n,
        count: 0,
        spent: new Map<string, bigint>(),
      };
      const n = cents(row.amount);
      if (n > 0n) g.income += n;
      else {
        g.expenses -= n;
        for (const x of row.split)
          g.spent.set(x.name, (g.spent.get(x.name) ?? 0n) + x.amount);
      }
      g.count++;
      groups.set(key, g);
    }
    return Array.from(groups, ([month, g]) => ({
      month,
      income: decimal(g.income),
      expenses: decimal(g.expenses),
      count: g.count,
      spent: g.spent,
    })).reverse();
  };
  const months = totals((x) => x.slice(0, 7)),
    weeks = totals(week);
  const budgets = budgetFor(months, budgetText);
  const observations = months
    .slice(-6)
    .map(({ month, income, expenses, count }) => ({
      month,
      income,
      expenses,
      count,
    }));
  if (
    observations.some(
      (x) =>
        !money.safeParse(x.income).success ||
        !money.safeParse(x.expenses).success,
    )
  )
    throw Error("Monthly total exceeds the planner limit.");
  return {
    rows,
    skipped,
    months,
    weeks,
    budgets,
    observations,
    excluded: rows.length - included.length,
  };
}

// Recalculate only allocations when editing a draft. Missing months break the chain.
type Month = { month: string; spent: Map<string, bigint> };
export function budgetFor(months: Month[], budgetText: string) {
  const limits = new Map<string, bigint>();
  for (const [n, l] of lines(budgetText).entries()) {
    const [name, amt, ...extra] = csv(l);
    if (
      !valid(name) ||
      extra.length ||
      !money.safeParse(amt).success ||
      cents(amt) < 0n ||
      limits.has(name)
    )
      throw Error("Check monthly limit " + (n + 1));
    limits.set(name, cents(amt));
  }

  const latest = months.at(-1);
  if (!latest) return [];
  const serial = (date: string) =>
    Number(date.slice(0, 4)) * 12 + Number(date.slice(5));
  let start = months.length - 1;
  while (
    start > 0 &&
    serial(months[start].month) - serial(months[start - 1].month) === 1
  )
    start--;
  // Visit only months with activity in each category. Quiet months add a full limit.
  const history = new Map<string, { balance: bigint; next: number }>();
  for (let i = start; i < months.length - 1; i++) {
    for (const [name, spent] of months[i].spent) {
      const limit = limits.get(name);
      if (limit === undefined) continue;
      const prev = history.get(name) ?? { balance: 0n, next: start };
      const balance = prev.balance + BigInt(i + 1 - prev.next) * limit - spent;
      history.set(name, { balance: balance > 0n ? balance : 0n, next: i + 1 });
    }
  }
  return [...new Set([...limits.keys(), ...latest.spent.keys()])].map(
    (category) => {
      const limit = limits.get(category);
      const prev = history.get(category) ?? { balance: 0n, next: start };
      const carry =
        prev.balance + BigInt(months.length - 1 - prev.next) * (limit ?? 0n);
      return {
        category,
        limit: limit === undefined ? null : decimal(limit),
        carry: decimal(carry),
        spent: decimal(latest.spent.get(category) ?? 0n),
      };
    },
  );
}
export type Sheet = ReturnType<typeof statement>;
export function balances(budgets: Sheet["budgets"], roll: boolean) {
  let limits = 0n,
    carry = 0n,
    unassigned = 0n,
    spent = 0n,
    over = 0n,
    remaining = 0n,
    count = 0;
  const items = budgets.map((b) => {
    const amount = cents(b.spent),
      extra = roll ? cents(b.carry) : 0n;
    const cap = b.limit === null ? null : cents(b.limit) + extra;
    const left = cap === null ? null : cap - amount;
    if (left === null) unassigned += amount;
    else {
      count++;
      spent += amount;
      limits += cents(b.limit!);
      carry += extra;
      if (left < 0n) over -= left;
      else remaining += left;
    }
    return { ...b, amount, cap, left, extra };
  });
  return {
    items,
    limits,
    carry,
    spent,
    remaining,
    over,
    unassigned,
    net: remaining - over,
    count,
  };
}
export function purchaseIndex(report: Sheet) {
  const month = report.months.at(-1)!.month;
  const groups = new Map<
    string,
    { date: string; merchant: string; amount: bigint; split: boolean }[]
  >();
  let pending = 0n;
  for (const row of report.rows) {
    if (
      !row.date.startsWith(month) ||
      row.category_id === "transfer" ||
      cents(row.amount) >= 0n
    )
      continue;
    if (row.pending) {
      pending -= cents(row.amount);
      continue;
    }
    const parts = new Map<string, bigint>();
    for (const piece of row.split)
      parts.set(piece.name, (parts.get(piece.name) ?? 0n) + piece.amount);
    for (const [key, amount] of parts) {
      const list = groups.get(key) ?? [];
      list.push({
        date: row.date,
        merchant: row.description,
        amount,
        split: parts.size > 1,
      });
      groups.set(key, list);
    }
  }
  return { pending, groups };
}
