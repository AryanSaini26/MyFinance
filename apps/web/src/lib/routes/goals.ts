import { simulation } from "./simulation";
import { rates } from "./rates";
import { versions } from "./versions";
import { solveWealth, wealthInput } from "../wealth-plan";
import { z } from "zod";
import { db, transaction } from "../db";
import { ApiError } from "../errors";
import { cents, forecastGoals, type GoalInput } from "../goal-plan";
import { calendarMonth, currency, money, uuid } from "../validation";
import { json, ok } from "./shared";

const nonnegative = money.refine((v) => Number(v) >= 0);
const positive = money.refine((v) => Number(v) > 0);
type Goal = GoalInput & { currency: string };
async function listGoals(user: string, selected: string): Promise<Goal[]> {
  return (
    await db().query<Goal>(
      `SELECT g.id,g.name,g.currency,g.target::text,to_char(g.due_month,'YYYY-MM') AS due_month,
      COALESCE(sum(c.amount),0)::numeric(18,2)::text AS saved
      FROM savings_goals g LEFT JOIN goal_contributions c ON c.goal_id=g.id AND c.user_id=g.user_id
      WHERE g.user_id=$1 AND g.currency=$2 AND g.archived_at IS NULL
      GROUP BY g.id ORDER BY g.due_month,g.id`,
      [user, selected],
    )
  ).rows;
}

export async function goals(req: Request, path: string[], user: string) {
  const route = path.join("/");
  if (route === "goals/risk") return simulation(req, user);
  if (route === "goals/rates" && req.method === "GET") return rates();
  if (route === "goals/versions") return versions(req, user);
  if (route === "goals" && req.method === "GET") {
    const selected = currency.parse(
      new URL(req.url).searchParams.get("currency") ?? "CAD",
    );
    return ok(await listGoals(user, selected));
  }
  if (route === "goals" && req.method === "POST") {
    const body = z
      .object({
        name: z.string().trim().min(1).max(100),
        currency,
        target: positive,
        dueMonth: calendarMonth,
      })
      .strict()
      .parse(await json(req));
    // Serialize creation per user to bound scenario work and prevent a concurrent cap bypass.
    return transaction(async (c) => {
      await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
      const count = (
        await c.query(
          "SELECT count(*)::int AS n FROM savings_goals WHERE user_id=$1 AND archived_at IS NULL",
          [user],
        )
      ).rows[0].n;
      if (count >= 100)
        throw new ApiError(
          409,
          "GOAL_LIMIT",
          "Archive an existing goal before adding another",
        );
      return ok(
        (
          await c.query(
            "INSERT INTO savings_goals(user_id,name,currency,target,due_month) VALUES($1,$2,$3,$4,$5) RETURNING id",
            [
              user,
              body.name,
              body.currency,
              body.target,
              body.dueMonth + "-01",
            ],
          )
        ).rows[0],
        201,
      );
    });
  }
  if (route === "goals/wealth" && req.method === "POST") {
    const plan = wealthInput.parse(await json(req));
    return ok(
      solveWealth(
        plan,
        plan.includeGoals ? await listGoals(user, plan.currency) : [],
      ),
    );
  }
  if (route === "goals/forecast" && req.method === "POST") {
    const input = z
      .object({
        currency,
        startMonth: calendarMonth,
        monthlyIncome: nonnegative,
        monthlyExpenses: nonnegative,
        months: z.number().int().min(1).max(120),
      })
      .strict()
      .parse(await json(req));
    const maxMonths =
      (9999 - Number(input.startMonth.slice(0, 4))) * 12 +
      13 -
      Number(input.startMonth.slice(5));
    if (input.months > maxMonths)
      throw new ApiError(400, "HORIZON", "Forecast exceeds year 9999");
    return ok(
      forecastGoals(
        await listGoals(user, input.currency),
        input.startMonth,
        input.monthlyIncome,
        input.monthlyExpenses,
        input.months,
      ),
    );
  }
  if (path[0] === "goals" && path.length === 2 && req.method === "DELETE") {
    const id = uuid.parse(path[1]);
    const result = await db().query(
      "UPDATE savings_goals SET archived_at=COALESCE(archived_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id",
      [id, user],
    );
    if (!result.rowCount)
      throw new ApiError(404, "NOT_FOUND", "Goal not found");
    return ok({ archived: true });
  }
  if (
    path[0] !== "goals" ||
    path.length !== 3 ||
    path[2] !== "contributions" ||
    req.method !== "POST"
  )
    return null;
  const goalId = uuid.parse(path[1]);
  const input = z
    .object({
      amount: money.refine((v) => Number(v) !== 0),
      idempotencyKey: uuid,
    })
    .strict()
    .parse(await json(req));
  return transaction(async (c) => {
    const goal = (
      await c.query(
        "SELECT target::text, archived_at FROM savings_goals WHERE id=$1 AND user_id=$2 FOR UPDATE",
        [goalId, user],
      )
    ).rows[0];
    if (!goal) throw new ApiError(404, "NOT_FOUND", "Goal not found");
    const previous = (
      await c.query(
        "SELECT id,amount::text FROM goal_contributions WHERE goal_id=$1 AND idempotency_key=$2",
        [goalId, input.idempotencyKey],
      )
    ).rows[0];
    if (previous) {
      if (cents(previous.amount) !== cents(input.amount))
        throw new ApiError(
          409,
          "CONFLICT",
          "This request key has a different amount",
        );
      return ok({ id: previous.id, replay: true });
    }
    if (goal.archived_at)
      throw new ApiError(409, "ARCHIVED", "Goal is archived");
    const saved = (
      await c.query(
        "SELECT COALESCE(sum(amount),0)::text AS saved FROM goal_contributions WHERE goal_id=$1",
        [goalId],
      )
    ).rows[0].saved;
    const next = cents(saved) + cents(input.amount);
    if (next < 0n || next > cents(goal.target))
      throw new ApiError(
        409,
        "CONTRIBUTION_RANGE",
        "Contribution would put saved funds outside the goal target",
      );
    const result = await c.query(
      "INSERT INTO goal_contributions(goal_id,user_id,amount,idempotency_key) VALUES($1,$2,$3,$4) RETURNING id",
      [goalId, user, input.amount, input.idempotencyKey],
    );
    return ok({ id: result.rows[0].id, replay: false }, 201);
  });
}
