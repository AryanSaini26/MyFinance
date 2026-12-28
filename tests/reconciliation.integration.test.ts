import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { handle } from "../apps/web/src/lib/api";
import { newSession, sessionCookie } from "../apps/web/src/lib/auth";
import { db } from "../apps/web/src/lib/db";

const origin = "http://localhost:3000";
const worker = vi.fn<typeof fetch>();
const owner = randomUUID(),
  other = randomUUID(),
  accountId = randomUUID();
const secret = "synthetic-reconciliation-worker-key";
const bounds = {
  from: "2024-01-01",
  to: "2024-12-31",
  currency: "CAD",
  opening: -500,
  closing: 99,
};
const body = { accountId, ...bounds };
const totals = { count: 2, credits: 701, debits: 101, net: 600 };
const report = {
  ...bounds,
  ...totals,
  computed: 100,
  difference: 1,
  matched: false,
  daily: [{ date: "2024-02-29", ...totals, balance: 100 }],
  scope: "Posted activity dates only.",
  postingVersions: { "2024-02-29": "a".repeat(64) },
};
let ownerCookie: string, otherCookie: string;

function submit(data: unknown, cookie = ownerCookie, path = "reconcile") {
  return handle(
    new Request(origin + "/api/accounts/" + path, {
      method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),
    ["accounts", path],
  );
}

it("serializes decision retries, rejects conflicts and undoes only the selected day", async () => {
  const base = { accountId, day: "2024-02-28", evidence: "a".repeat(64) };
  const write = {
    ...base,
    action: "delay",
    revision: 0,
    operation: randomUUID(),
  };
  const send = (payload: unknown, cookie?: string) =>
    submit(payload, cookie, "reviews");
  expect((await send(write, otherCookie)).status).toBe(404);
  expect((await send(write, "")).status).toBe(401);
  expect((await send({ ...write, csv: "never" })).status).toBe(400);
  const twins = await Promise.all([send(write), send(write)]);
  for (const r of twins)
    expect(await r.json()).toEqual({
      revision: 1,
      decision: "delay",
      canUndo: true,
    });
  expect((await send({ ...write, action: "correction" })).status).toBe(409);
  const changes = ["unresolved", "correction"].map((action) =>
    send({ ...write, action, revision: 1, operation: randomUUID() }),
  );
  expect((await Promise.all(changes)).map((x) => x.status).sort()).toEqual([
    200, 409,
  ]);
  const next = { ...write, day: "2024-02-29", operation: randomUUID() };
  expect((await send(next)).status).toBe(200);
  const undo = (revision: number) =>
    send({ ...base, action: "undo", revision, operation: randomUUID() });
  expect(await (await undo(2)).json()).toEqual({
    revision: 3,
    decision: "delay",
    canUndo: true,
  });
  expect(await (await undo(3)).json()).toEqual({
    revision: 4,
    decision: "open",
    canUndo: false,
  });
  expect((await undo(4)).status).toBe(409);
  expect(await (await send(write)).json()).toMatchObject({
    revision: 4,
    decision: "open",
  });
  expect(
    await (await send({ ...base, action: "read", day: next.day })).json(),
  ).toMatchObject({ revision: 1, decision: "delay" });
  expect(
    await (
      await send({ ...base, action: "read", evidence: "b".repeat(64) })
    ).json(),
  ).toMatchObject({ revision: 0, decision: "open" });
  expect(
    (
      await db().query(
        "SELECT revision FROM statement_reviews WHERE account_id=$1",
        [accountId],
      )
    ).rowCount,
  ).toBe(5);
});

beforeAll(async () => {
  vi.stubEnv("COOKIE_SECURE", "false");
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("SYNC_SERVICE_URL", "http://worker.test");
  vi.stubEnv("SYNC_SERVICE_SECRET", secret);
  vi.stubGlobal("fetch", worker);
  await db().query(
    "INSERT INTO users(id,email,password_hash) VALUES($1,$2,'disabled'),($3,$4,'disabled')",
    [owner, owner + "@example.test", other, other + "@example.test"],
  );
  await db().query(
    "INSERT INTO accounts(id,user_id,name,type,currency) VALUES($1,$2,'Example','manual','CAD')",
    [accountId, owner],
  );
  ownerCookie = sessionCookie(await newSession(owner)).split(";")[0];
  otherCookie = sessionCookie(await newSession(other)).split(";")[0];
});
beforeEach(() => {
  worker.mockReset();
});
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await db().query("DELETE FROM users WHERE id IN ($1,$2)", [owner, other]);
  await db().end();
});

it("binds the worker request to the session and returns the aggregate report unchanged", async () => {
  worker.mockResolvedValueOnce(Response.json(report));
  const result = await submit(body);
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(await result.json()).toEqual(report);
  expect(worker).toHaveBeenCalledOnce();
  const [url, init] = worker.mock.calls[0];
  expect(url).toBe("http://worker.test/reconcile");
  expect(init).toMatchObject({
    method: "POST",
    cache: "no-store",
    redirect: "error",
  });
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  expect(init?.headers).toEqual({
    Authorization: "Bearer " + secret,
    "Content-Type": "application/json",
  });
  expect(JSON.parse(String(init?.body))).toEqual({
    ...bounds,
    account_id: accountId,
    user_id: owner,
    compare_postings: true,
  });
});

it("rejects missing sessions, another owner's account and unexpected bank data before contacting the worker", async () => {
  expect((await submit(body, "")).status).toBe(401);
  expect((await submit(body, otherCookie)).status).toBe(404);
  for (const invalid of [
    { user_id: other },
    { account_id: accountId },
    { csv: "private example" },
    { entries: [{ amount: 200 }] },
    { opening: 0.25 },
    { closing: Number.MAX_SAFE_INTEGER + 1 },
    { from: "2024-02-30" },
    { to: "2025-01-01" },
    { to: "2023-12-31" },
    { currency: "EUR" },
  ]) {
    const response = await submit({ ...body, ...invalid });
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("private example");
  }
  expect((await submit({ ...body, csv: "x".repeat(1024) })).status).toBe(413);
  expect(worker).not.toHaveBeenCalled();
});

it("keeps service failures, mismatched reports and extra fields private", async () => {
  for (const [status, expected] of [
    [409, 409],
    [422, 422],
    [401, 503],
    [500, 503],
  ]) {
    worker.mockResolvedValueOnce(new Response("private example", { status }));
    const result = await submit(body);
    expect(result.status).toBe(expected);
    expect(await result.text()).not.toContain("private example");
  }
  for (const response of [
    Response.json({ ...report, currency: "USD" }),
    Response.json({ ...report, postingVersions: {} }),
    Response.json({ ...report, csv: "private example" }),
    new Response("private example"),
  ]) {
    worker.mockResolvedValueOnce(response);
    const result = await submit(body);
    expect(result.status).toBe(503);
    expect(await result.text()).not.toContain("private example");
  }
  worker.mockRejectedValueOnce(
    new DOMException("private example", "TimeoutError"),
  );
  expect((await submit(body)).status).toBe(503);
});

it("scopes changed evidence, keeps an earlier label as history and rejects a stale first write", async () => {
  const { createHash } = await import("node:crypto");
  const day = "2024-03-03";
  const stamp = createHash("sha256").update("[]").digest("hex");
  const snapshot = { from: day, to: day, kind: "day", currency: "CAD", stamp };
  const old = {
    accountId,
    day,
    snapshot,
    evidence: "d".repeat(64),
    action: "delay",
    revision: 0,
    operation: randomUUID(),
  };
  const send = (payload: unknown) => submit(payload, ownerCookie, "reviews");
  expect((await send(old)).status).toBe(200);
  expect((await send(old)).status).toBe(200);
  const read = {
    accountId,
    day,
    snapshot,
    evidence: "e".repeat(64),
    action: "read",
  };
  expect(await (await send(read)).json()).toMatchObject({
    decision: "open",
    revision: 0,
    prior: { revision: 1, decision: "delay" },
  });
  expect(
    await (
      await send({ ...read, snapshot: { ...snapshot, kind: "close" } })
    ).json(),
  ).toMatchObject({ decision: "open", prior: null });
  expect(
    (await send({ ...read, snapshot: { ...snapshot, from: "2024-03-04" } }))
      .status,
  ).toBe(400);
  await db().query(
    "INSERT INTO transactions(user_id,account_id,source,date,amount,currency,description) VALUES($1,$2,'manual',$3,1.23,'CAD','Test')",
    [owner, accountId, day],
  );
  const stale = await send({
    ...old,
    evidence: read.evidence,
    operation: randomUUID(),
  });
  expect(stale.status).toBe(409);
  expect((await stale.json()).error.code).toBe("LEDGER_CHANGED");
});

it("binds bill edits to the signed-in owner and validates the worker receipt", async () => {
  const data = {
    accountId,
    currency: "CAD",
    action: "open",
    operation: randomUUID(),
    occurrence: randomUUID(),
    expected: 0,
    cents: 8000,
    due_on: "2027-05-14",
  };
  const bill = (value: unknown, cookie?: string) =>
    submit(value, cookie, "bills");
  expect((await bill(data, otherCookie)).status).toBe(404);
  expect((await bill({ ...data, user_id: other })).status).toBe(400);
  expect((await bill({ ...data, cents: 0.001 })).status).toBe(400);
  expect((await bill(data, "")).status).toBe(401);
  expect(worker).not.toHaveBeenCalled();
  const saved = { revision: 1, due: 8000, unpaid: 8000 };
  worker.mockResolvedValueOnce(Response.json(saved));
  expect(await (await bill(data)).json()).toEqual(saved);
  expect(worker.mock.calls[0][0]).toBe("http://worker.test/bills");
  expect(JSON.parse(String(worker.mock.calls[0][1]?.body))).toMatchObject({
    user_id: owner,
    account_id: accountId,
  });
  worker.mockResolvedValueOnce(Response.json({ ...saved, unpaid: 8001 }));
  expect((await bill(data)).status).toBe(503);
  worker.mockResolvedValueOnce(new Response(null, { status: 409 }));
  expect((await bill(data)).status).toBe(409);
  expect(
    await (await bill({ action: "inbox", currency: "CAD", accountId })).json(),
  ).toMatchObject({ invoices: [] });
});

it("forecasts beyond the picker and pauses on a changed live link until reversal", async () => {
  const input = {
    action: "inbox",
    currency: "CAD",
    accountId,
    period: { start: "2028-02-28", days: 30 },
  };
  const read = async () => (await submit(input, ownerCookie, "bills")).json();
  expect((await submit(input, otherCookie, "bills")).status).toBe(404);
  expect(
    (
      await submit(
        { ...input, period: { ...input.period, days: 31 } },
        ownerCookie,
        "bills",
      )
    ).status,
  ).toBe(400);
  const rows = await db().query(
    `INSERT INTO transactions(user_id,account_id,source,date,amount,currency,description,pending)
 SELECT $1,$2,'manual','2028-02-29',-1.23,'CAD','Test',i>51 FROM generate_series(1,52) i RETURNING id`,
    [owner, accountId],
  );
  const posting = rows.rows[0].id,
    occ = randomUUID(),
    link = randomUUID();
  await db().query(
    `INSERT INTO bill_events(user_id,account_id,occurrence,revision,operation,action,unit,request,due,unpaid,posting)
 VALUES($1,$2,$3,1,$4,'open','CAD','{"due_on":"2028-02-29"}',200,200,NULL),
 ($1,$2,$3,2,$5,'allocate','CAD','{"posted":-123}',200,77,$6)`,
    [owner, accountId, occ, randomUUID(), link, posting],
  );
  const report = await read();
  expect(report.postings).toHaveLength(50);
  expect(report.projection.posted).toEqual([
    { day: "2028-02-29", net: "-6273", count: 51 },
  ]);
  expect(report.invoices).toMatchObject([{ unpaid: "77", changed: false }]);
  await db().query("UPDATE transactions SET amount=-2 WHERE id=$1", [posting]);
  expect((await read()).invoices[0].changed).toBe(true);
  await db().query(
    `INSERT INTO bill_events(user_id,account_id,occurrence,revision,operation,action,unit,request,due,unpaid,target)
 VALUES($1,$2,$3,3,$4,'reverse','CAD','{}',200,200,$5)`,
    [owner, accountId, occ, randomUUID(), link],
  );
  expect((await read()).invoices).toMatchObject([
    { unpaid: "200", changed: false },
  ]);
  expect(worker).not.toHaveBeenCalled();
});
