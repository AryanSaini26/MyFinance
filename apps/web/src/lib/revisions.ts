import { timing, facts } from "./timeline";
import { z } from "zod";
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
