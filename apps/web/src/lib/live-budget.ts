import { cents, decimal } from "./goal-plan";
import { money } from "./validation";
export type MonthFact = {
  month: string;
  income: string;
  expenses: string;
  count: number;
};
export type BudgetWindow = { months: 1 | 3 | 6; partial: boolean };
export const defaultWindow: BudgetWindow = { months: 3, partial: false };
export function todayCanada(at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "America/Toronto",
  }).formatToParts(at);
  return ["year", "month", "day"]
    .map((type) => parts.find((p) => p.type === type)?.value)
    .join("-");
}
export function rolling(
  facts: MonthFact[],
  policy: BudgetWindow,
  today = todayCanada(),
) {
  const current = today.slice(0, 7);
  const end = new Date(current + "-01T00:00:00Z");
  if (!policy.partial) end.setUTCMonth(end.getUTCMonth() - 1);
  const stop = end.toISOString().slice(0, 7);
  end.setUTCMonth(end.getUTCMonth() - policy.months + 1);
  const start = end.toISOString().slice(0, 7);
  const observations = facts
    .filter((x) => x.count > 0 && x.month >= start && x.month <= stop)
    .sort((a, b) => a.month.localeCompare(b.month));
  if (
    !observations.length ||
    observations.some((x) =>
      [x.income, x.expenses].some(
        (v) => !money.safeParse(v).success || v.startsWith("-"),
      ),
    )
  )
    return null;
  const n = BigInt(observations.length);
  const mean = (key: "income" | "expenses") =>
    decimal(
      (observations.reduce((v, x) => v + cents(x[key]), 0n) + n / 2n) / n,
    );
  const takeHome = mean("income"),
    expenses = mean("expenses");
  if (
    !money.safeParse(takeHome).success ||
    !money.safeParse(expenses).success ||
    takeHome.startsWith("-") ||
    expenses.startsWith("-")
  )
    return null;
  return {
    observations,
    takeHome,
    expenses,
    net: decimal(cents(takeHome) - cents(expenses)),
    start,
    stop,
    partial: observations.some((x) => x.month === current),
  };
}
export type LiveBudget = NonNullable<ReturnType<typeof rolling>>;
