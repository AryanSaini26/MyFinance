import { z } from "zod/v4";
import { savePlan } from "./revisions";
import { balance, suggestions, type Book } from "./bank";
import {
  rolling,
  todayCanada,
  type BudgetWindow,
  type MonthFact,
} from "./live-budget";
import { cents, decimal } from "./goal-plan";
export const followPlan = z.strictObject({
  months: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  partial: z.boolean(),
  base: savePlan
    .pick({ plan: true, goals: true, calendar: true, name: true })
    .refine((x) => x.plan.currency === "CAD"),
});
export type FollowPlan = z.infer<typeof followPlan>;
export function deriveBudget(
  b: Book,
  policy: BudgetWindow,
  asOf = todayCanada(),
) {
  const totals = new Map<string, MonthFact>();
  for (const r of b.rows) {
    if (r.excluded || r.pending || r.paired || r.day > asOf) continue;
    const month = r.day.slice(0, 7);
    const t = totals.get(month) ?? {
      month,
      income: "0",
      expenses: "0",
      count: 0,
    };
    const n = cents(r.amount);
    if (n > 0n) t.income = decimal(cents(t.income) + n);
    else t.expenses = decimal(cents(t.expenses) - n);
    t.count++;
    totals.set(month, t);
  }
  const budget = rolling([...totals.values()], policy, asOf);
  if (!budget)
    return {
      error:
        "No eligible posted activity. Check the date window or include this month.",
      budget: null,
    };
  const inRange = (d: string) =>
    d <= asOf && d.slice(0, 7) >= budget.start && d.slice(0, 7) <= budget.stop;
  if (
    suggestions(b).some(
      ([a, c]) =>
        (!a.excluded && inRange(a.day)) || (!c.excluded && inRange(c.day)),
    )
  )
    return {
      error: "Review possible transfers before updating the plan.",
      budget: null,
    };
  if (
    b.checks?.some(
      (p) =>
        p.from.slice(0, 7) <= budget.stop &&
        p.to.slice(0, 7) >= budget.start &&
        (() => {
          const v = balance(
            b.rows,
            p.account,
            p.opening,
            p.closing,
            p.from,
            p.to,
          );
          return !v.count || cents(v.difference) !== 0n;
        })(),
    )
  )
    return {
      error:
        "A saved statement no longer balances. Reconcile it before updating the plan.",
      budget: null,
    };
  return { budget, error: "" };
}
