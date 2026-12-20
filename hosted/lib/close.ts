import { date, money } from "./validation";
import { balance, type Book, type Row } from "./bank";
import { cents, decimal } from "./goal-plan";
import { timeline, type Timeline } from "./timeline";

import { shiftDay } from "./timeline";
export { shiftDay, payDay } from "./timeline";
function words(label: string) {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(
      (w) =>
        w.length > 1 &&
        !/^\d+$/.test(w) &&
        ![
          "pos",
          "visa",
          "debit",
          "inc",
          "ltd",
          "payment",
          "online",
          "preauth",
        ].includes(w),
    );
}
function similar(a: string, b: string) {
  const left = new Set(words(a)),
    right = new Set(words(b));
  const same = [...left].filter((x) => right.has(x)).length;
  return same > 0 && same / Math.max(left.size, right.size) >= 0.5;
}
// A candidate is never used twice. Only accept one-to-one exact matches automatically.
// Text variations and changes to the date or amount always require review.
export function reconcileCalendar(cal: Timeline, book: Book, asOf: string) {
  const schedule = timeline(cal).logs;
  const index = new Map<string, Row[]>();
  for (const r of book.rows) {
    if (r.pending || r.day > asOf) continue;
    const key = JSON.stringify([r.account.trim().toLowerCase(), r.day]);
    const group = index.get(key) ?? [];
    group.push(r);
    index.set(key, group);
  }
  const candidates = schedule.map((e) => {
    const amount = cents(e.change);
    const matches: Row[] = [];
    for (let delta = -3; delta <= 3; delta++) {
      const k = JSON.stringify([
        e.account.trim().toLowerCase(),
        shiftDay(e.day, delta),
      ]);
      for (const r of index.get(k) ?? []) {
        const value = cents(r.amount),
          diff = amount - value;
        if (value > 0n !== amount > 0n || !similar(e.name, r.memo)) continue;
        if (
          e.name.trim().toLowerCase() !== r.memo.trim().toLowerCase() &&
          (diff < 0n ? -diff : diff) * 5n > (amount < 0n ? -amount : amount)
        )
          continue;
        matches.push(r);
      }
    }
    return matches;
  });
  const uses = new Map<string, number>();
  for (const list of candidates)
    for (const r of list) uses.set(r.uid, (uses.get(r.uid) ?? 0) + 1);
  return schedule.map((e, i) => {
    const list = candidates[i],
      only =
        list.length === 1 && uses.get(list[0].uid) === 1 ? list[0] : undefined;
    const exact =
      only &&
      only.day === e.day &&
      cents(only.amount) === cents(e.change) &&
      only.memo.trim().toLowerCase() === e.name.trim().toLowerCase();
    return {
      event: e,
      status: exact
        ? "Matched"
        : list.length
          ? "Review"
          : e.day > asOf
            ? "Upcoming"
            : "Missing",
      row: only,
      choices: list.length,
      difference: only ? decimal(cents(only.amount) - cents(e.change)) : null,
    };
  });
}
export function openingAudit(cal: Timeline, b: Book) {
  return cal.accounts.map((a) => {
    const previous = b.checks?.find(
      (x) => x.account === a.name && x.to === shiftDay(cal.start, -1),
    );
    if (!previous || a.asOf !== cal.start)
      return { name: a.name, state: "Unverified" };
    const check = balance(
      b.rows,
      previous.account,
      previous.opening,
      previous.closing,
      previous.from,
      previous.to,
    );
    return {
      name: a.name,
      state:
        check.count &&
        cents(check.difference) === 0n &&
        cents(previous.closing) === cents(a.balance)
          ? "Verified"
          : "Mismatch",
    };
  });
}

export type Mark = { day: string; value: string; flow: string };
// Marks are closing values AFTER end-of-period external cash flows.
export function performance(opening: string, marks: Mark[]) {
  let prior = cents(opening),
    factor = 1,
    profit = 0n,
    added = 0n,
    last = "";
  const path = marks.map((m) => {
    const value = cents(m.value),
      flow = cents(m.flow);
    if (
      !date.safeParse(m.day).success ||
      prior <= 0n ||
      value < 0n ||
      value - flow < 0n ||
      m.day <= last
    )
      throw Error(
        "Use ascending valuation dates and positive opening capital.",
      );
    const gain = value - flow - prior;
    factor *= Number(value - flow) / Number(prior);
    if (!Number.isFinite(factor * 100))
      throw Error("Return exceeds the supported range.");
    profit += gain;
    added += flow;
    prior = value;
    last = m.day;
    return { ...m, gain: decimal(gain), returnPct: (factor - 1) * 100 };
  });
  return {
    path,
    returnPct: (factor - 1) * 100,
    gain: decimal(profit),
    flow: decimal(added),
    value: decimal(prior),
  };
}

export function performanceStatement(opening: string, input: string) {
  if (input.length > 100000) throw Error("Statement is too long.");
  const lines = input.trim().split(/\r?\n/);
  if (lines.length > 600) throw Error("Use at most 600 valuation rows.");
  const marks = lines.map((line, i) => {
    const cells = line.split(",").map((c) => c.trim());
    const [day, value, flow] = cells;
    if (
      cells.length !== 3 ||
      !date.safeParse(day).success ||
      !money.safeParse(value).success ||
      !money.safeParse(flow).success
    )
      throw Error(
        "Check row " +
          (i + 1) +
          ". Use YYYY-MM-DD, closing value and signed external flow with no currency symbols.",
      );
    return { day, value, flow };
  });
  if (!money.safeParse(opening).success)
    throw Error("Check the starting value.");
  return performance(opening, marks);
}
