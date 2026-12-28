import { z } from "zod";
import { transaction } from "../db";
import { ApiError } from "../errors";
import { currency, date, uuid } from "../validation";
import { json, ok, ownedAccount } from "./shared";

const scope = { accountId: uuid, currency };
const ref = { ...scope, occurrence: uuid };
const edit = { ...ref, operation: uuid, expected: z.int().nonnegative() };
const amount = z.int().nonnegative();
const transfer = {
  ...edit,
  cents: z.int().positive(),
  posting: uuid,
  posted: z.int(),
};
const request = z.discriminatedUnion("action", [
  z.strictObject({
    ...scope,
    action: z.literal("inbox"),
    period: z
      .strictObject({
        start: date.refine((v) => v < "9999-01-01"),
        days: z.union([z.literal(30), z.literal(90), z.literal(365)]),
      })
      .optional(),
  }),
  z.strictObject({ ...ref, action: z.literal("read") }),
  z.strictObject({
    ...edit,
    action: z.literal("open"),
    due_on: date,
    cents: z.int().positive(),
  }),
  z.strictObject({ ...edit, action: z.literal("adjust"), cents: amount }),
  z.strictObject({ ...transfer, action: z.literal("allocate") }),
  z.strictObject({ ...transfer, action: z.literal("refund"), target: uuid }),
  z.strictObject({ ...edit, action: z.literal("reverse"), target: uuid }),
]);
const fields = { revision: z.int().nonnegative(), due: amount, unpaid: amount };
const receipt = z.strictObject(fields);
const snapshot = z.strictObject({
  ...fields,
  due_on: z.union([date, z.literal("")]),
  needs_review: z.boolean(),
  history: z.array(
    z.strictObject({
      ...fields,
      action: z.enum(["open", "adjust", "allocate", "refund", "reverse"]),
      operation: uuid,
      posting: uuid.optional(),
      target: uuid.optional(),
      at: z.iso.datetime({ offset: true }),
      posting_changed: z.boolean().optional(),
      cents: amount,
    }),
  ),
});

export async function bills(req: Request, user: string) {
  const input = request.parse(await json(req, 2048));
  const { accountId, ...body } = input;
  if (input.action === "inbox") {
    return transaction(async (client) => {
      await client.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY",
      );
      const account = await ownedAccount(accountId, user, client);
      if (account.currency !== input.currency)
        throw new ApiError(
          409,
          "ACCOUNT_CHANGED",
          "Refresh the account currency.",
        );

      // The original day never changes. Each later revision carries a new unpaid amount.
      const params = [user, accountId, input.currency];
      const invoices = await client.query(
        `WITH changed AS (
 SELECT DISTINCT x.occurrence FROM bill_events x
 LEFT JOIN transactions t ON t.user_id=x.user_id AND t.account_id=x.account_id AND t.id=x.posting
 WHERE x.user_id=$1 AND x.account_id=$2 AND x.unit=$3 AND x.posting IS NOT NULL
 AND (t.id IS NULL OR t.removed_at IS NOT NULL OR t.pending OR t.currency<>x.unit
      OR t.amount*100<>(x.request->>'posted')::numeric)
 AND NOT EXISTS (SELECT 1 FROM bill_events r WHERE r.user_id=x.user_id
      AND r.account_id=x.account_id AND r.action='reverse' AND r.target=x.operation)
 )
 SELECT DISTINCT ON (e.occurrence) e.occurrence,o.request->>'due_on' AS day,e.unpaid::text, e.revision, EXISTS(SELECT FROM changed WHERE changed.occurrence=e.occurrence) AS changed
 FROM bill_events e JOIN bill_events o USING (user_id,account_id,occurrence)
 WHERE e.user_id=$1 AND e.account_id=$2 AND e.unit=$3 AND o.revision=1
 ORDER BY e.occurrence,e.revision DESC`,
        params,
      );
      const postings = await client.query(
        `SELECT id, to_char(date,'YYYY-MM-DD') AS day, description, trunc(amount*100)::text AS posted
 FROM transactions WHERE user_id=$1 AND account_id=$2 AND currency=$3 AND NOT pending AND removed_at IS NULL AND amount<>0 AND abs(amount*100)<=9007199254740991
 ORDER BY date DESC,id LIMIT 50`,
        params,
      );
      const period = input.period;
      const projection = period
        ? {
            ...period,
            posted: (
              await client.query(
                `SELECT to_char(date,'YYYY-MM-DD') AS day, trunc(sum(amount)*100)::text AS net, count(*)::int AS count
      FROM transactions WHERE user_id=$1 AND account_id=$2 AND currency=$3 AND NOT pending AND removed_at IS NULL
      AND date >= $4::date AND date < $4::date + $5::int GROUP BY date ORDER BY date`,
                [...params, period.start, period.days],
              )
            ).rows,
          }
        : undefined;
      return ok({
        projection,
        invoices: invoices.rows.sort(
          (a, b) =>
            Number(b.unpaid) - Number(a.unpaid) || a.day.localeCompare(b.day),
        ),
        postings: postings.rows,
      });
    });
  }
  const account = await ownedAccount(accountId, user);
  if (account.currency !== input.currency)
    throw new ApiError(409, "ACCOUNT_CHANGED", "Refresh the account currency.");
  const unavailable = new ApiError(
    503,
    "BILLS_UNAVAILABLE",
    "Bill history unavailable. Refresh before retrying.",
  );
  const secret = process.env.SYNC_SERVICE_SECRET;
  if (!secret || secret.length < 32) throw unavailable;
  const response = await fetch(
    (process.env.SYNC_SERVICE_URL ?? "http://localhost:8080") + "/bills",
    {
      method: "POST",
      body: JSON.stringify({
        ...body,
        user_id: user,
        account_id: accountId.toLowerCase(),
      }),
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + secret,
      },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(7000)]),
      cache: "no-store",
      redirect: "error",
    },
  ).catch(() => {
    throw unavailable;
  });
  const errors: Record<number, string> = {
    400: "Check the amount and date.",
    404: "Posting or account not found.",
    409: "The bill or payment changed. Refresh and review the new balance.",
    422: "Check the amount left on this bill and on the selected posting.",
  };
  if (!response.ok) {
    if (errors[response.status])
      throw new ApiError(
        response.status,
        "BILL_REVIEW",
        errors[response.status],
      );
    throw unavailable;
  }
  const result = (input.action === "read" ? snapshot : receipt).safeParse(
    await response.json().catch(() => null),
  );
  if (
    !result.success ||
    result.data.unpaid > result.data.due ||
    (input.action !== "read" && result.data.revision !== input.expected + 1)
  )
    throw unavailable;
  return ok(result.data);
}
