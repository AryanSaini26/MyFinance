import { z } from "zod";
import { ApiError } from "../errors";
import { currency, date, uuid } from "../validation";
import { json, ok, ownedAccount } from "./shared";

// The statement file stays in the browser. Both ledgers use signed integer cents.
const period = {
  from: date,
  to: date,
  currency,
  opening: z.int(),
  closing: z.int(),
};
const input = z
  .strictObject({ accountId: uuid, ...period })
  .refine(
    ({ from, to }) =>
      from <= to && Date.parse(to) - Date.parse(from) <= 365 * 86400000,
  );
const movement = {
  count: z.int().nonnegative(),
  credits: z.int().nonnegative(),
  debits: z.int().nonnegative(),
  net: z.int(),
};
const report = z.strictObject({
  ...period,
  ...movement,
  computed: z.int(),
  difference: z.int(),
  matched: z.boolean(),
  daily: z
    .array(z.strictObject({ date, ...movement, balance: z.int() }))
    .max(366),
  postingVersions: z
    .record(date, z.string().regex(/^[a-f0-9]{64}$/))
    .default({}),
  scope: z.string().min(1).max(512),
});
const errors: Record<number, string> = {
  400: "Check the statement dates and balances.",
  404: "Account not found.",
  409: "The statement and posted entries must use the account currency.",
  422: "The statement totals exceed the supported range.",
};

export async function reconcile(req: Request, user: string) {
  const parsed = input.safeParse(await json(req, 1024));
  if (!parsed.success)
    throw new ApiError(400, "INVALID_STATEMENT", errors[400]);
  const { accountId, ...statement } = parsed.data;
  await ownedAccount(accountId, user);
  const secret = process.env.SYNC_SERVICE_SECRET;
  const unavailable = new ApiError(
    503,
    "RECONCILIATION_UNAVAILABLE",
    "Statement comparison is unavailable. Try again shortly.",
  );
  if (!secret || secret.length < 32) throw unavailable;
  const response = await fetch(
    (process.env.SYNC_SERVICE_URL ?? "http://localhost:8080") + "/reconcile",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...statement,
        account_id: accountId.toLowerCase(),
        user_id: user,
        compare_postings: true,
      }),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(7000)]),
      cache: "no-store",
      redirect: "error",
    },
  ).catch(() => {
    throw unavailable;
  });
  if (!response.ok) {
    const message = errors[response.status];
    if (message)
      throw new ApiError(response.status, "RECONCILIATION_FAILED", message);
    throw unavailable;
  }
  // Only return a complete aggregate for this statement, even during a worker rollout.
  const result = report.safeParse(await response.json().catch(() => null));
  if (
    !result.success ||
    result.data.currency !== statement.currency ||
    result.data.from !== statement.from ||
    result.data.to !== statement.to ||
    result.data.opening !== statement.opening ||
    result.data.closing !== statement.closing ||
    result.data.daily.length !==
      Object.keys(result.data.postingVersions).length ||
    result.data.daily.some((d) => !result.data.postingVersions[d.date])
  )
    throw unavailable;
  return ok(result.data);
}
