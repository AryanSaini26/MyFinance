import { createHash } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db";
import { ApiError } from "../errors";
import { date, uuid, currency } from "../validation";
import { json, ok } from "./shared";

const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const digest = (x: unknown) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const identity = {
  accountId: uuid,
  day: date,
  evidence: fingerprint,
  // Old clients can read and edit their separate aggregate-only histories.
  snapshot: z
    .strictObject({
      from: date,
      to: date,
      currency,
      kind: z.enum(["day", "close"]),
      stamp: fingerprint,
    })
    .optional(),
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
  const { accountId, day, snapshot, action } = input;
  if (
    snapshot &&
    (snapshot.from > day ||
      snapshot.to < day ||
      Date.parse(snapshot.to) - Date.parse(snapshot.from) > 365 * 86400000 ||
      (snapshot.kind === "close" && day !== snapshot.to))
  ) {
    throw new ApiError(400, "REVIEW_RANGE", "Invalid statement review dates.");
  }
  const scope = snapshot
    ? digest([
        "scope.v2",
        user,
        accountId.toLowerCase(),
        snapshot.from,
        snapshot.to,
        day,
        snapshot.currency,
        snapshot.kind,
      ])
    : null;
  const evidence = snapshot
    ? digest([scope, input.evidence, snapshot.stamp])
    : input.evidence;
  const key = [user, accountId, day, evidence];
  return transaction(async (c) => {
    // Serialize even the first write, when there is no decision row yet.
    const account = await c.query(
      "SELECT id,currency FROM accounts WHERE user_id=$1 AND id=$2 AND active" +
        (action === "read" ? "" : " FOR UPDATE"),
      [user, accountId],
    );
    if (!account.rowCount)
      throw new ApiError(404, "ACCOUNT_NOT_FOUND", "Account not found.");
    // Compare the evidence against the current ledger even on a first write
    // (when there is no existing revision to protect a stale browser tab).
    if (snapshot) {
      const period = snapshot.kind === "close";
      const rows = await c.query<{
        date: string;
        version: string;
        valid: boolean;
      }>(
        `SELECT to_char(date,'YYYY-MM-DD') AS date,
         statement_posting_version($2::uuid,$5::text,date,array_agg(amount)) AS version,
         bool_and(currency=$5) AS valid
         FROM transactions WHERE user_id=$1 AND account_id=$2 AND date BETWEEN $3::date AND $4::date
         AND NOT pending AND removed_at IS NULL GROUP BY date ORDER BY date`,
        [
          user,
          accountId,
          period ? snapshot.from : day,
          period ? snapshot.to : day,
          snapshot.currency,
        ],
      );
      if (
        account.rows[0].currency !== snapshot.currency ||
        rows.rows.some((d) => !d.valid) ||
        digest(rows.rows.map((r) => [r.date, r.version])) !== snapshot.stamp
      ) {
        throw new ApiError(
          409,
          "LEDGER_CHANGED",
          "Account activity changed. Compare balances again before reviewing.",
        );
      }
    }
    const query = `SELECT revision,decision,undo_to FROM statement_reviews
     WHERE user_id=$1 AND account_id=$2 AND source_day=$3 AND evidence=$4`;
    const latest =
      (await c.query<Entry>(query + " ORDER BY revision DESC LIMIT 1", key))
        .rows[0] ?? empty;
    if (action === "read") {
      if (!scope) return ok(view(latest));
      const history = await c.query(
        `SELECT decision,revision,created_at AS "at" FROM statement_reviews
          WHERE user_id=$1 AND account_id=$2 AND source_day=$3 AND evidence<>$4 AND comparison_scope=$5
          ORDER BY created_at DESC,revision DESC LIMIT 1`,
        [...key, scope],
      );
      return ok({ ...view(latest), prior: history.rows[0] ?? null });
    }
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
        `INSERT INTO statement_reviews(user_id,account_id,source_day,evidence,revision,operation,action,decision,undo_to,comparison_scope)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING revision,decision,undo_to`,
        [
          ...key,
          latest.revision + 1,
          input.operation,
          action,
          decision,
          undoTo,
          scope,
        ],
      )
    ).rows[0];
    return ok(view(row));
  });
}
