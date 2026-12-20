import { timing, facts } from "./timeline";
import { z } from "zod/v4";
import { wealthInput, solveWealth } from "./wealth-plan";
import { calendarMonth, money, uuid } from "./validation";
const goal = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(100),
  target: money,
  saved: z.string().regex(/^-?(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/),
  due_month: calendarMonth,
});
export const savePlan = z.strictObject({
  request: uuid,
  parent: z.number().int().min(0).max(2147483646),
  name: z.string().trim().min(1).max(60),
  plan: wealthInput,
  goals: z.array(goal).max(100),
  schema: z.literal(1),
  calendar: timing.optional(),
  observations: facts.optional(),
  basedOn: z.number().int().positive().optional(),
});
export type SavePlan = z.infer<typeof savePlan>;
export function snapshot(payload: SavePlan) {
  return {
    payload,
    result: solveWealth(payload.plan, payload.goals),
    revision: payload.parent + 1,
    created: new Date().toISOString(),
    archived: false,
  };
}
export type Revision = ReturnType<typeof snapshot>;

import { cents, decimal, type GoalInput } from "./goal-plan";
import type { WealthInput } from "./wealth-plan";
type Observations = NonNullable<SavePlan["observations"]>;
export function monthlyMean(values: Observations, k: "income" | "expenses") {
  const rows = values.filter((x) => x.count > 0);
  if (!rows.length) return null;
  const n = BigInt(rows.length);
  return (rows.reduce((sum, x) => sum + cents(x[k]), 0n) + n / 2n) / n;
}
// Reconcile changes in the recorded result, then goals, then the observed spending
// baseline. The residual includes manual overrides and all other plan changes.
export function explain(
  row: Revision,
  p: WealthInput,
  goals: GoalInput[],
  now: Observations,
) {
  const before = row.payload.plan,
    prior = row.payload.observations ?? [];
  const recorded = cents(row.result.takeHome);
  const replayed = cents(solveWealth(before, row.payload.goals).takeHome);
  const goalStep = cents(solveWealth(before, goals).takeHome);
  const current = cents(solveWealth(p, goals).takeHome);
  const a = monthlyMean(prior, "expenses"),
    b = monthlyMean(now, "expenses");
  const spending = a === null || b === null ? null : b - a;
  const rest = current - goalStep - (spending ?? 0n);
  return {
    policy: replayed - recorded,
    goals: goalStep - replayed,
    spending,
    rest,
    total: current - recorded,
    months: [...new Set([...prior, ...now].map((r) => r.month))]
      .sort()
      .flatMap((month) => {
        const old = prior.find((r) => r.month === month),
          next = now.find((r) => r.month === month);
        const delta = (k: "income" | "expenses") =>
          cents(next?.[k] ?? "0") - cents(old?.[k] ?? "0");
        if (
          !delta("income") &&
          !delta("expenses") &&
          old?.count === next?.count
        )
          return [];
        return [
          [
            month,
            old ? (next ? "Revised" : "Removed") : "Added",
            decimal(delta("income")),
            decimal(delta("expenses")),
          ],
        ];
      }),
  };
}
