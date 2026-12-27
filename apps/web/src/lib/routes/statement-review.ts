import { z } from "zod";
import { transaction } from "../db";
import { ApiError } from "../errors";
import { date, uuid } from "../validation";
import { json, ok } from "./shared";

const identity = {
  accountId: uuid,
  day: date,
  evidence: z.string().regex(/^[a-f0-9]{64}$/),
};
const request = z.discriminatedUnion("action", [
  z.strictObject({ ...identity, action: z.literal("read") }),
  z.strictObject({
    ...identity,
    action: z.enum(["delay", "correction", "unresolved", "undo"]),
    revision: z.int().nonnegative(),
    operation: uuid,
  }),
]);
type Entry = { revision: number; decision: string; undo_to: number };
const empty: Entry = { revision: 0, decision: "open", undo_to: 0 };
const view = (row: Entry) => ({
  revision: row.revision,
  decision: row.decision,
  canUndo: row.decision !== "open",
});
const conflict = () =>
  new ApiError(
    409,
    "REVIEW_CHANGED",
    "This review changed. Refresh the decision before editing.",
  );

export async function statementReview(req: Request, user: string) {
  const input = request.parse(await json(req, 1024));
  const { accountId, day, evidence, action } = input;
  const key = [user, accountId, day, evidence];
  return transaction(async (c) => {
    // Serialize even the first write, when there is no decision row yet.
    const account = await c.query(
      "SELECT id FROM accounts WHERE user_id=$1 AND id=$2 AND active" +
        (action === "read" ? "" : " FOR UPDATE"),
      [user, accountId],
    );
    if (!account.rowCount)
      throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
    const query = `SELECT revision,decision,undo_to FROM statement_reviews
     WHERE user_id=$1 AND account_id=$2 AND source_day=$3 AND evidence=$4`;
    const latest =
      (await c.query<Entry>(query + " ORDER BY revision DESC LIMIT 1", key))
        .rows[0] ?? empty;
    if (action === "read") return ok(view(latest));
    const previous = await c.query(
      `SELECT source_day=$3::date AND evidence=$4 AND action=$5 AND revision=$6 AS identical
      FROM statement_reviews WHERE user_id=$1 AND account_id=$2 AND operation=$7`,
      [...key, action, input.revision + 1, input.operation],
    );
    if (previous.rowCount) {
      if (!previous.rows[0].identical) throw conflict();
      // A delayed retry must never regress the UI past a later edit.
      return ok(view(latest));
    }
    if (input.revision !== latest.revision) throw conflict();
    let decision: string = action;
    let undoTo = latest.revision;
    if (action === "undo") {
      if (latest.decision === "open") throw conflict();
      const target =
        latest.undo_to === 0
          ? empty
          : (
              await c.query<Entry>(query + " AND revision=$5", [
                ...key,
                latest.undo_to,
              ])
            ).rows[0];
      if (!target) throw conflict();
      decision = target.decision;
      undoTo = target.undo_to;
    }
    const row = (
      await c.query<Entry>(
        `INSERT INTO statement_reviews(user_id,account_id,source_day,evidence,revision,operation,action,decision,undo_to)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING revision,decision,undo_to`,
        [
          ...key,
          latest.revision + 1,
          input.operation,
          action,
          decision,
          undoTo,
        ],
      )
    ).rows[0];
    return ok(view(row));
  });
}
