import { z } from "zod/v4";
import { cents, decimal } from "./goal-plan";
import { date, money, calendarMonth } from "./validation";
const label = z.string().trim().min(1).max(60);
const positive = money.refine((v) => Number(v) >= 0);
export const timing = z
  .strictObject({
    start: date.refine((x) => x.slice(0, 4) < "9998"),
    days: z.union([z.literal(30), z.literal(90), z.literal(365)]),
    closures: z.array(date).max(100).optional(),
    funding: z
      .array(
        z.strictObject({
          id: z.string().min(1).max(64),
          source: z.number().int().min(-1).max(5),
          priority: z.number().int().min(1).max(3),
        }),
      )
      .max(100)
      .optional(),
    accounts: z
      .array(
        z.strictObject({
          name: label,
          asOf: date,
          balance: money,
          buffer: positive,
        }),
      )
      .min(1)
      .max(6),
    events: z
      .array(
        z.strictObject({
          name: label,
          from: z.number().int().nonnegative(),
          to: z.number().int().nonnegative().nullable(),
          amount: money.refine((v) => Number(v) !== 0),
          date,
          earlyPay: z.boolean().optional(),
          delay: z.number().int().min(0).max(30),
          every: z.enum(["Once", "Weekly", "Biweekly", "Monthly", "Yearly"]),
        }),
      )
      .max(100),
  })
  .refine(
    (v) =>
      (v.funding ?? []).every((x) => x.source < v.accounts.length) &&
      v.events.every(
        (x) =>
          (!x.earlyPay || (x.to === null && Number(x.amount) > 0)) &&
          x.from < v.accounts.length &&
          (x.to === null ||
            (x.to < v.accounts.length &&
              x.to !== x.from &&
              Number(x.amount) < 0)),
      ),
  );
export const facts = z
  .array(
    z.object({
      month: calendarMonth,
      income: positive,
      expenses: positive,
      count: z.number().int().nonnegative(),
    }),
  )
  .max(6);
export type Timeline = z.infer<typeof timing>;
export function example(start: string): Timeline {
  const day = start + "-01";
  return {
    start: day,
    days: 90,
    accounts: [
      { name: "Chequing", balance: "1400", asOf: day, buffer: "500" },
      { name: "Savings", balance: "3500", asOf: day, buffer: "1000" },
    ],
    events: [
      {
        name: "Rent",
        date: day,
        amount: "-1800",
        from: 0,
        to: null,
        every: "Monthly",
        delay: 0,
      },
      {
        name: "Paycheque",
        date: start + "-07",
        amount: "2200",
        from: 0,
        to: null,
        every: "Biweekly",
        delay: 0,
      },
      {
        name: "Groceries",
        date: start + "-09",
        amount: "-120",
        from: 0,
        to: null,
        every: "Weekly",
        delay: 0,
      },
    ],
  };
}
const dayMS = 86400000;
function stamp(s: string) {
  return Date.parse(s + "T00:00:00Z");
}
const iso = (n: number) => new Date(n).toISOString().slice(0, 10);
function occurs(s: string, first: string, every: string) {
  const diff = (stamp(s) - stamp(first)) / dayMS;
  if (diff < 0) return false;
  if (diff === 0) return true;
  if (every === "Once") return false;
  if (every === "Weekly" || every === "Biweekly")
    return diff % (every === "Weekly" ? 7 : 14) === 0;
  if (every === "Yearly" && s.slice(5, 7) !== first.slice(5, 7)) return false;
  const d = new Date(stamp(s));
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return (
    Number(s.slice(8)) === Math.min(d.getUTCDate(), Number(first.slice(8)))
  );
}
export const shiftDay = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export function payDay(d: string, closures: string[] = []) {
  const closed = new Set(closures);
  for (let i = 0; i < 32; i++) {
    const day = shiftDay(d, -i),
      weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !closed.has(day)) return day;
  }
  throw Error("No business day within the preceding month.");
}
export function timeline(input: Timeline, depositLag = 0) {
  if (!Number.isInteger(depositLag) || depositLag < 0 || depositLag > 14)
    throw new RangeError("Choose a deposit delay between 0 and 14 days.");
  const p = timing.parse(input);
  if (p.accounts.some((x) => x.asOf !== p.start))
    throw Error(
      "Confirm each opening balance for the first day before using the forecast.",
    );
  const sums = p.accounts.map((x) => cents(x.balance)),
    buffers = p.accounts.map((x) => cents(x.buffer));
  const minimum = sums.map((x, i) => x - buffers[i]);
  const first = minimum.map((x) => (x < 0n ? p.start : ""));
  const logs: {
    day: string;
    name: string;
    account: string;
    change: string;
    balance: string;
    gap: string;
  }[] = [];
  const daily: { day: string; balances: string[]; total: string }[] = [];
  // Expand nominal dates beyond the horizon, as a Sunday payday can land
  // on the final Friday in the window. Never move the recurrence anchor.
  const shifted = new Map<string, Timeline["events"]>();
  for (const e of p.events) {
    if (!e.earlyPay) continue;
    for (let i = 0; i < p.days + 31; i++) {
      const nominal = iso(stamp(p.start) + i * dayMS);
      if (!occurs(nominal, e.date, e.every)) continue;
      const actual = payDay(nominal, p.closures);
      if (actual < p.start || actual >= iso(stamp(p.start) + p.days * dayMS))
        continue;
      // Apply the stress after the business-day adjustment, preserving recurrence.
      const posted = iso(stamp(actual) + depositLag * dayMS);
      const list = shifted.get(posted) ?? [];
      list.push(e);
      shifted.set(posted, list);
    }
  }
  let inTransit = 0n;
  for (let i = 0; i < p.days; i++) {
    const now = stamp(p.start) + dayMS * i,
      day = iso(now);
    const ops: {
      name: string;
      amount: bigint;
      index: number;
      transfer: boolean;
    }[] = [];
    for (const e of shifted.get(day) ?? [])
      ops.push({
        name: e.name,
        index: e.from,
        amount: cents(e.amount),
        transfer: false,
      });
    for (const e of p.events) {
      if (e.earlyPay) continue;
      // Opening balances already include deposits before the window.
      // Transfers have their own settlement lag and must never move here.
      const lag = e.to === null && cents(e.amount) > 0n ? depositLag : 0;
      if (
        i >= lag &&
        occurs(lag ? iso(now - lag * dayMS) : day, e.date, e.every)
      )
        ops.push({
          name: e.name,
          index: e.from,
          amount: cents(e.amount),
          transfer: e.to !== null,
        });
      // Earlier debits are already reflected in confirmed opening balances.
      if (
        e.to !== null &&
        i >= e.delay &&
        occurs(iso(now - e.delay * dayMS), e.date, e.every)
      )
        ops.push({
          name: e.name,
          index: e.to,
          amount: -cents(e.amount),
          transfer: true,
        });
    }
    for (const op of ops.sort((a, b) => Number(a.amount - b.amount))) {
      const j = op.index;
      sums[j] += op.amount;
      if (op.transfer) inTransit -= op.amount;
      const gap = sums[j] - buffers[j];
      if (gap < minimum[j]) minimum[j] = gap;
      if (gap < 0n && !first[j]) first[j] = day;
      logs.push({
        day,
        name: op.name,
        account: p.accounts[j].name,
        change: decimal(op.amount),
        balance: decimal(sums[j]),
        gap: decimal(gap),
      });
    }
    daily.push({
      day,
      balances: sums.map(decimal),
      total: decimal(sums.reduce((s, x) => s + x, 0n)),
    });
  }
  return {
    logs,
    daily,
    inTransit: decimal(inTransit),
    first: first.filter(Boolean).sort()[0] ?? null,
    needed: decimal(minimum.reduce((s, x) => (x < 0n ? s - x : s), 0n)),
    accounts: p.accounts.map((x, i) => ({
      name: x.name,
      first: first[i],
      closing: decimal(sums[i]),
      low: decimal(minimum[i] + buffers[i]),
      free: decimal(minimum[i]),
    })),
  };
}
export function payoffMonths(amount: number, apr: number, payment: number) {
  if (
    ![amount, apr, payment].every(Number.isFinite) ||
    amount < 0 ||
    apr < 0 ||
    payment < 0
  )
    throw Error("Check loan inputs");
  let balance = Math.round(amount * 100),
    interest = 0;
  const path = [balance / 100];
  while (balance > 0 && path.length <= 600) {
    const charge = Math.round((balance * apr) / 1200);
    if (charge >= Math.round(payment * 100)) return null;
    interest += charge;
    balance = Math.max(0, balance + charge - Math.round(payment * 100));
    path.push(balance / 100);
  }
  return balance
    ? null
    : { months: path.length - 1, interest: interest / 100, path };
}
type Posted = {
  id: string;
  account_id: string;
  date: string;
  amount: string;
  description: string;
  pending: boolean;
  category_id: string;
};
// A suggestion needs three posted debits. Keep the supporting dates and amounts
// so a reviewer can distinguish a subscription from coincidental spending.
export function recurring(rows: Posted[], start: string) {
  if (!date.safeParse(start).success) return [];
  const merchants = new Map<string, Posted[]>();
  for (const x of rows) {
    if (
      x.pending ||
      x.category_id === "transfer" ||
      !date.safeParse(x.date).success ||
      !money.safeParse(x.amount).success ||
      cents(x.amount) >= 0n
    )
      continue;
    const normalized = x.description.trim().toLowerCase().replace(/\s+/g, " ");
    if (!normalized) continue;
    const key = JSON.stringify([x.account_id, normalized]);
    const group = merchants.get(key) ?? [];
    group.push(x);
    merchants.set(key, group);
  }

  function candidate(group: Posted[]) {
    if (group.length < 3) return [];
    const recent = group.slice(0, 3);
    const [a, b, c] = recent;
    const amounts = recent.map((x) => -cents(x.amount));
    const low = amounts.reduce((m, n) => (n < m ? n : m));
    const high = amounts.reduce((m, n) => (n > m ? n : m));
    if (high * 5n > low * 6n) return [];
    const intervals = [
      stamp(a.date) - stamp(b.date),
      stamp(b.date) - stamp(c.date),
    ].map((n) => n / dayMS);
    const every = intervals.every((x) => x === 7)
      ? "Weekly"
      : intervals.every((x) => x === 14)
        ? "Biweekly"
        : intervals.every((x) => x >= 27 && x <= 32)
          ? "Monthly"
          : null;
    if (!every || stamp(start) - stamp(a.date) > dayMS * 65) return [];

    // Retain the month-end anchor across February. An early posting has
    // already satisfied this cycle, even if the nominal date is still ahead.
    const anchor =
      every === "Monthly"
        ? recent
            .map((x) => x.date)
            .sort((x, y) => Number(y.slice(8)) - Number(x.slice(8)))[0]
        : a.date;
    const interval = every === "Monthly" ? 27 : every === "Weekly" ? 7 : 14;
    let next = Math.max(stamp(start), stamp(a.date) + interval * dayMS);
    const lastDate = stamp("9999-12-31");
    while (next <= lastDate && !occurs(iso(next), anchor, every)) next += dayMS;
    if (next > lastDate) return [];
    return [
      {
        low: Number(low) / 100,
        high: Number(high) / 100,
        id: a.id,
        name: a.description.slice(0, 60),
        amount: a.amount,
        date: iso(next),
        last: a.date,
        every: every as Timeline["events"][number]["every"],
        evidence: recent
          .reverse()
          .map(({ date, amount }) => ({ date, amount })),
      },
    ];
  }

  return Array.from(merchants.values()).flatMap((group) => {
    group.sort((a, b) => b.date.localeCompare(a.date));
    // Distinct fixed subscriptions can interleave at a single merchant.
    // Never reuse their evidence in a third, variable suggestion.
    const prices = new Map<bigint, Posted[]>();
    for (const row of group) {
      const price = cents(row.amount);
      const series = prices.get(price) ?? [];
      series.push(row);
      prices.set(price, series);
    }
    const fixed = Array.from(prices.values()).flatMap(candidate);
    if (fixed.length > 1) return fixed;
    return candidate(group);
  });
}

// Hypothetical earmarks only. A dollar of headroom can appear in one row at most.
export function allocations(
  p: Timeline,
  goals: import("./goal-plan").GoalInput[],
) {
  const room = timeline(p).accounts.map((a) => cents(a.free));
  return goals
    .map((g) => ({ g, rule: p.funding?.find((x) => x.id === g.id) }))
    .sort(
      (a, b) =>
        (a.rule?.priority ?? 2) - (b.rule?.priority ?? 2) ||
        a.g.due_month.localeCompare(b.g.due_month) ||
        a.g.id.localeCompare(b.g.id),
    )
    .map(({ g, rule }) => {
      const i = rule?.source ?? -1;
      const available = room[i] ?? 0n;
      const needed = cents(g.target) - cents(g.saved);
      const reserved =
        available <= 0n || needed <= 0n
          ? 0n
          : available < needed
            ? available
            : needed;
      if (i >= 0) room[i] -= reserved;
      return {
        goal: g,
        source: i,
        priority: rule?.priority ?? 2,
        reserved: decimal(reserved),
        left: decimal(needed > 0n ? needed - reserved : 0n),
      };
    });
}
export function calendarDiff(a: Timeline, b: Timeline) {
  const lines = (v: Timeline) => {
    const label = (i: number) =>
      (v.accounts[i]?.name ?? "Unknown") + " #" + (i + 1);
    return [
      v.start + " · " + v.days + " days",
      ...v.accounts.map(
        (x, i) =>
          label(i) +
          " · " +
          x.balance +
          " opening · " +
          x.buffer +
          " buffer · " +
          x.asOf,
      ),
      ...(v.closures ?? []).map((d) => "Payroll closure · " + d),
      ...v.events.map((x) =>
        [
          x.name,
          x.date,
          x.every + (x.earlyPay ? " · preceding business day" : ""),
          x.amount,
          label(x.from) +
            (x.to === null ? "" : " → " + label(x.to) + " +" + x.delay + "d"),
        ].join(" · "),
      ),
    ];
  };
  const difference = (one: string[], other: string[]) =>
    one.filter((x) => {
      const i = other.indexOf(x);
      if (i < 0) return true;
      other.splice(i, 1);
      return false;
    });
  return [
    ...difference(lines(a), lines(b)).map((x) => ["Saved only", x]),
    ...difference(lines(b), lines(a)).map((x) => ["Draft only", x]),
  ];
}
