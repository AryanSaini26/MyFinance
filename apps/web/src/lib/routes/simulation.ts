import { z } from "zod";
import { db } from "../db";
import { ApiError } from "../errors";
import { json, ok } from "./shared";
const amount = z.number().min(0).max(1e16);
const input = z
  .strictObject({
    start: amount,
    lostIncome: amount.optional(),
    bonus: amount.optional(),
    bonusMonth: z.number().int().nonnegative().optional(),
    delay: z.number().int().min(0).max(600).optional(),
    fxLoss: z.number().min(0).max(1).optional(),
    monthly: z.number().min(-1e16).max(1e16),
    annual: z.number().min(-0.1).max(0.15),
    sigma: z.number().min(0).max(0.6),
    crash: z.number().min(0).max(1),
    at: z.number().int().nonnegative(),
    gap: z.number().int().nonnegative(),
    rent: amount,
    extra: amount,
    seed: z.number().int().min(0).max(4294967295),
    due: z.array(amount).min(1).max(600),
  })
  .refine(
    (v) =>
      (v.bonusMonth ?? 0) < v.due.length &&
      v.at < v.due.length &&
      v.gap <= v.due.length,
  );
const response = z.object({
  paths: z.array(z.tuple([z.number(), z.number()])).length(250),
  baseReserve: z.number(),
  stressReserve: z.number(),
});
export async function simulation(req: Request, user: string) {
  if (req.method === "DELETE") {
    await db().query("DELETE FROM simulation_checkpoints WHERE user_id=$1", [
      user,
    ]);
    return ok({ ok: true });
  }
  if (req.method !== "POST") return;
  const parameters = input.parse(await json(req));
  const prior = (
    await db().query(
      "SELECT run_id,parameters=$2::jsonb AS matches,result FROM simulation_checkpoints WHERE user_id=$1",
      [user, parameters],
    )
  ).rows[0];
  const previous = prior?.matches ? prior.result.paths : [];
  const offset = previous.length;
  if (offset === 2000) return ok({ ...prior.result, resumed: offset });
  const secret = process.env.SYNC_SERVICE_SECRET;
  if (!secret || secret.length < 32)
    throw new ApiError(503, "RISK_UNAVAILABLE", "Worker is unavailable");
  let result;
  try {
    const r = await fetch(
      (process.env.SYNC_SERVICE_URL ?? "http://localhost:8080") + "/risk",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + secret,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ input: parameters, offset, count: 250 }),
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(10000)]),
      },
    );
    if (!r.ok) throw Error();
    result = response.parse(await r.json());
  } catch {
    throw new ApiError(
      503,
      "RISK_UNAVAILABLE",
      "Worker unavailable. Retry or use browser mode.",
    );
  }
  result.paths = [...previous, ...result.paths];
  const saved = prior
    ? await db().query(
        "UPDATE simulation_checkpoints SET run_id=gen_random_uuid(),parameters=$2,result=$3,updated_at=now() WHERE user_id=$1 AND run_id=$4",
        [user, parameters, result, prior.run_id],
      )
    : await db().query(
        "INSERT INTO simulation_checkpoints(user_id,parameters,result) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [user, parameters, result],
      );
  if (!saved.rowCount)
    throw new ApiError(
      409,
      "STALE",
      "Another run changed this checkpoint. Retry to resume.",
    );
  return ok({ ...result, resumed: offset });
}
