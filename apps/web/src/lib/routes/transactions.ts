import { randomUUID } from "node:crypto";
import { cents } from "../goal-plan";
import { z } from "zod";
import { db, transaction } from "../db";
import { ApiError, assertFound } from "../errors";

import {
  calendarMonth,
  category,
  currency,
  date,
  entry,
  uuid,
} from "../validation";

import { classify } from "../classification";
import { importKey, parseCsv } from "../imports";
import { json, ok, ownedAccount, validCategory } from "./shared";
export async function transactions(req: Request, path: string[], user: string) {
  const method = req.method,
    route = path.join("/"),
    url = new URL(req.url);
  if (route === "ledger/replay" && method === "POST") {
    const body = z
      .discriminatedUnion("action", [
        z.strictObject({
          action: z.literal("save"),
          id: uuid,
          month: calendarMonth,
          currency,
          category: category.optional(),
          limit: z.number().int().positive(),
        }),
        z.strictObject({
          action: z.literal("compare"),
          id: uuid,
          to: z.number().int().nonnegative().optional(),
        }),
        z.strictObject({ action: z.literal("list") }),
      ])
      .parse(await json(req, 1024));
    const key = process.env.SYNC_SERVICE_SECRET;
    const unavailable = new ApiError(
      503,
      "REPLAY_BUSY",
      "Replay unavailable. Retry shortly.",
    );
    if (!key || key.length < 32) throw unavailable;
    const response = await fetch(
      (process.env.SYNC_SERVICE_URL ?? "http://localhost:8080") + "/replay",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...body, user }),
        signal: AbortSignal.timeout(12000),
        cache: "no-store",
      },
    ).catch(() => {
      throw unavailable;
    });
    if (!response.ok) {
      const message: Record<number, string> = {
        400: "Check the report or revision range.",
        404: "Report not found.",
        409: "Report settings differ. Save a new report.",
        422: "This range exceeds the replay limit. Choose an earlier end revision.",
      };
      if (message[response.status])
        throw new ApiError(
          response.status,
          "REPLAY_FAILED",
          message[response.status],
        );
      throw unavailable;
    }
    return ok(await response.json());
  }
  if (route === "transactions/pairs" && method === "POST") {
    const { first, second } = z
      .strictObject({ first: uuid, second: uuid })
      .parse(await json(req));
    return transaction(async (c) => {
      const pair = (
        await c.query(
          "SELECT id,amount::text,account_id,currency,transfer_pair FROM transactions WHERE id=ANY($1::uuid[]) AND user_id=$2 AND NOT pending AND removed_at IS NULL ORDER BY id FOR UPDATE",
          [[first, second], user],
        )
      ).rows;
      if (pair.length !== 2)
        throw new ApiError(404, "NOT_FOUND", "Select two settled entries");
      const [a, b] = pair;
      if (a.transfer_pair && a.transfer_pair === b.transfer_pair)
        return ok({ id: a.transfer_pair });
      if (
        a.transfer_pair ||
        b.transfer_pair ||
        a.currency !== b.currency ||
        a.account_id === b.account_id ||
        cents(a.amount) === 0n ||
        cents(a.amount) + cents(b.amount) !== 0n
      )
        throw new ApiError(
          409,
          "NOT_MATCHED",
          "Use equal and opposite entries in different accounts",
        );
      const id = randomUUID();
      await c.query(
        "UPDATE transactions SET transfer_pair=$1,updated_at=now() WHERE user_id=$2 AND id=ANY($3::uuid[])",
        [id, user, [first, second]],
      );
      return ok({ id }, 201);
    });
  }
  if (
    path.length === 3 &&
    path[0] === "transactions" &&
    path[1] === "pairs" &&
    method === "DELETE"
  ) {
    const result = await db().query(
      "UPDATE transactions SET transfer_pair=NULL,updated_at=now() WHERE user_id=$1 AND transfer_pair=$2",
      [user, uuid.parse(path[2])],
    );
    if (!result.rowCount)
      throw new ApiError(404, "NOT_FOUND", "Transfer missing");
    return ok({ ok: true });
  }
  if (route === "ledger/changes" && method === "GET") {
    const code = currency.parse(url.searchParams.get("currency"));
    return ok(
      (
        await db().query(
          `SELECT l.sequence,l.state,l.transaction_id,l.old_amount,l.amount,l.recorded_at,t.description,t.canonical_id FROM ledger_changes l JOIN transactions t ON t.id=l.transaction_id AND t.user_id=l.user_id WHERE l.user_id=$1 AND l.currency=$2 ORDER BY sequence DESC LIMIT 50`,
          [user, code],
        )
      ).rows,
    );
  }
  if (route === "transactions" && method === "GET") {
    const filter = z
      .object({
        accountId: uuid.optional(),
        categoryId: category.optional(),
        currency: currency.optional(),
        search: z.string().max(100).optional(),
        from: date.optional(),
        to: date.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).max(100000).default(0),
      })
      .strict()
      .parse(Object.fromEntries(url.searchParams));
    const values: unknown[] = [user];
    const conditions = ["t.user_id=$1", "t.removed_at IS NULL"];
    for (const [v, column] of [
      [filter.accountId, "t.account_id"],
      [filter.currency, "t.currency"],
      [
        filter.categoryId,
        "CASE WHEN t.transfer_pair IS NOT NULL THEN 'transfer' ELSE COALESCE(t.category_override_id,t.predicted_category_id) END",
      ],
      [filter.from, "t.date >="],
      [filter.to, "t.date <="],
    ] as const)
      if (v) {
        values.push(v);
        conditions.push(
          column +
            (column.endsWith(">=") || column.endsWith("<=") ? "" : " =") +
            ` $${values.length}`,
        );
      }
    if (filter.search) {
      values.push(filter.search);
      conditions.push(
        `strpos(lower(t.description), lower($${values.length})) > 0`,
      );
    }
    values.push(filter.limit, filter.offset);
    return ok(
      (
        await db().query(
          `SELECT t.id,t.transfer_pair,t.canonical_id,t.account_id,t.description,t.amount,t.currency,to_char(t.date,'YYYY-MM-DD') AS date,t.pending,t.source,t.predicted_category_id,t.category_override_id,CASE WHEN t.transfer_pair IS NOT NULL THEN 'transfer' ELSE COALESCE(t.category_override_id,t.predicted_category_id) END AS category_id FROM transactions t WHERE ${conditions.join(" AND ")} ORDER BY t.date DESC,t.id DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
          values,
        )
      ).rows,
    );
  }
  if (route === "transactions" && method === "POST") {
    const body = entry.parse(await json(req));
    const result = await transaction(async (c) => {
      const a = await ownedAccount(body.accountId, user, c);
      if (a.item_id)
        throw new ApiError(
          400,
          "LINKED_ACCOUNT",
          "Use a manual account for manual transactions",
        );
      if (body.categoryId) await validCategory(body.categoryId, c);
      return (
        await c.query(
          `INSERT INTO transactions(user_id,account_id,description,amount,currency,date,source,predicted_category_id,category_override_id,import_key) VALUES($1,$2,$3,$4,$5,$6,'manual',$7,$8,$9) RETURNING id`,
          [
            user,
            a.id,
            body.description,
            body.amount,
            a.currency,
            body.date,
            classify(body.description).category,
            body.categoryId ?? null,
            body.idempotencyKey ? "manual:" + body.idempotencyKey : null,
          ],
        )
      ).rows[0];
    });
    return ok(result, 201);
  }
  if (path[0] === "transactions" && path.length === 2 && method === "PATCH") {
    const id = uuid.parse(path[1]);
    const body = z
      .object({ categoryId: category.nullable() })
      .strict()
      .parse(await json(req));
    if (body.categoryId) await validCategory(body.categoryId);
    assertFound(
      (
        await db().query(
          "UPDATE transactions SET category_override_id=$1,updated_at=now() WHERE id=$2 AND user_id=$3 AND removed_at IS NULL RETURNING id",
          [body.categoryId, id, user],
        )
      ).rows[0],
    );
    return ok({ ok: true });
  }
  if (route === "imports/csv" && method === "POST") {
    const body = z
      .object({ accountId: uuid, csv: z.string().max(1_000_000) })
      .strict()
      .parse(await json(req, 1_100_000));
    const rows = parseCsv(body.csv);
    // Decimal strings go straight to PostgreSQL numeric. The ordinal
    // preserves source order in the change log, including same-day rows.
    const batch = rows.map((row, ordinal) => ({
      ordinal,
      import_key: importKey(body.accountId.toLowerCase(), row.external_id),
      description: row.description,
      amount: row.amount,
      date: row.date,
      category: classify(row.description).category,
    }));
    const payload = JSON.stringify(batch);
    // Take the account lock before touching any import keys or replay heads.
    // Opposite file orders otherwise let two writers each hold a row needed
    // by the other. NO KEY UPDATE still permits unrelated FK checks.
    const inserted = await transaction(async (c) => {
      const a = assertFound(
        (
          await c.query<{
            id: string;
            item_id: string | null;
            currency: string;
          }>(
            "SELECT id,item_id,currency FROM accounts WHERE id=$1 AND user_id=$2 AND active FOR NO KEY UPDATE",
            [body.accountId, user],
          )
        ).rows[0],
      );
      if (a.item_id)
        throw new ApiError(
          400,
          "LINKED_ACCOUNT",
          "Use a manual account for CSV imports",
        );

      const args = [user, a.id, a.currency, payload];
      const incoming = `jsonb_to_recordset($4::jsonb) AS i(
        ordinal int, import_key text, description text, amount numeric, date date, category text
      )`;
      const result = await c.query(
        `INSERT INTO transactions(user_id,account_id,description,amount,currency,date,source,predicted_category_id,import_key)
         SELECT $1,$2,i.description,i.amount,$3,i.date,'csv',i.category,i.import_key
         FROM ${incoming} ORDER BY i.ordinal
         ON CONFLICT(user_id,import_key) DO NOTHING`,
        args,
      );
      // Read after the insert so this also checks duplicate IDs inside the
      // same upload. A changed fact rolls back the entire ledger revision.
      const count = result.rowCount ?? 0;
      if (count < rows.length) {
        const mismatch = await c.query(
          `SELECT 1 FROM ${incoming}
           WHERE NOT EXISTS (
             SELECT 1 FROM transactions t
             WHERE t.user_id=$1 AND t.account_id=$2 AND t.currency=$3
               AND t.source='csv' AND t.import_key=i.import_key
               AND t.description=i.description AND t.amount=i.amount AND t.date=i.date
           ) LIMIT 1`,
          args,
        );
        if (mismatch.rowCount)
          throw new ApiError(
            409,
            "IMPORT_CONFLICT",
            "An external_id was reused with different data",
          );
      }
      return count;
    });
    return ok({ inserted, duplicates: rows.length - inserted }, 201);
  }

  return null;
}
