import { z } from "zod";
import { savePlan, snapshot } from "../revisions";
import { transaction, db } from "../db";
import { ApiError } from "../errors";
import { currency } from "../validation";
import { json, ok } from "./shared";
const fields = "revision,payload,result,created_at AS created,archived";
export async function versions(req: Request, user: string) {
  if (req.method === "GET") {
    const code = currency.parse(new URL(req.url).searchParams.get("currency"));
    const before = z.coerce
      .number()
      .int()
      .positive()
      .max(2147483647)
      .parse(new URL(req.url).searchParams.get("before") ?? 2147483647);
    return ok(
      (
        await db().query(
          "SELECT " +
            fields +
            " FROM wealth_versions WHERE user_id=$1 AND currency=$2 AND revision<$3 ORDER BY revision DESC LIMIT 20",
          [user, code, before],
        )
      ).rows,
    );
  }
  if (req.method === "PATCH") {
    const p = z
      .strictObject({
        currency,
        revision: z.number().int().positive().max(2147483647),
        archived: z.boolean(),
      })
      .parse(await json(req));
    const update = await db().query(
      "UPDATE wealth_versions SET archived=$4 WHERE user_id=$1 AND currency=$2 AND revision=$3",
      [user, p.currency, p.revision, p.archived],
    );
    if (!update.rowCount)
      throw new ApiError(404, "NOT_FOUND", "Version missing");
    return ok({ archived: p.archived });
  }
  if (req.method !== "POST") return;
  const p = savePlan.parse(await json(req, 131072));
  const row = snapshot(p);
  // These are historical scenario inputs, never writes to the user's actual goals.
  return transaction(async (c) => {
    await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [user]);
    const args = [user, p.plan.currency];
    const prev = (
      await c.query(
        "SELECT " +
          fields +
          ",payload=$4::jsonb AS equal FROM wealth_versions WHERE user_id=$1 AND currency=$2 AND request_id=$3",
        [...args, p.request, JSON.stringify(p)],
      )
    ).rows[0];
    if (prev) {
      if (!prev.equal)
        throw new ApiError(409, "REUSED", "Request identifier reused");
      delete prev.equal;
      return ok(prev);
    }
    const last = await c.query(
      "SELECT coalesce(max(revision),0) AS n FROM wealth_versions WHERE user_id=$1 AND currency=$2",
      args,
    );
    if (last.rows[0].n !== p.parent)
      throw new ApiError(
        409,
        "STALE",
        "Newer plan saved. Refresh history, compare and retry.",
      );
    return ok(
      (
        await c.query(
          "INSERT INTO wealth_versions(user_id,currency,revision,request_id,payload,result) VALUES($1,$2,$3,$4,$5,$6) RETURNING " +
            fields,
          [...args, row.revision, p.request, p, row.result],
        )
      ).rows[0],
      201,
    );
  });
}
