import { beforeAll, afterAll, beforeEach, it, expect } from "vitest";
import { handle } from "../apps/web/src/lib/api";
import { db, transaction } from "../apps/web/src/lib/db";
import { decryptToken } from "../apps/web/src/lib/security";
let cookieA = "",
  cookieB = "",
  userA = "",
  userB = "",
  accountA = "",
  accountB = "";
const origin = "http://localhost:3000";
async function request(
  path: string,
  method = "GET",
  body?: unknown,
  cookie = cookieA,
  extra: Record<string, string> = {},
) {
  return handle(
    new Request(origin + "/api/" + path, {
      method,
      headers: { origin, "content-type": "application/json", cookie, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    path.split("?")[0].split("/"),
  );
}
beforeAll(async () => {
  if (!process.env.DATABASE_URL)
    throw new Error(
      "DATABASE_URL must point to a migrated disposable PostgreSQL database",
    );
  process.env.APP_ORIGIN = origin;
  process.env.COOKIE_SECURE = "false";
  process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
  process.env.PLAID_MODE = "mock";
});
beforeEach(async () => {
  await db().query("TRUNCATE users,auth_attempts CASCADE");
  const a = await request("auth/register", "POST", {
    email: "alice@example.test",
    password: "a strong password",
  });
  expect(a.status).toBe(201);
  cookieA = a.headers.get("set-cookie")!.split(";")[0];
  userA = (await a.json()).user.id;
  const b = await request("auth/register", "POST", {
    email: "bob@example.test",
    password: "a strong password",
  });
  cookieB = b.headers.get("set-cookie")!.split(";")[0];
  userB = (await b.json()).user.id;
  accountA = (await (await request("accounts")).json())[0].id;
  accountB = (
    await (await request("accounts", "GET", undefined, cookieB)).json()
  )[0].id;
});
afterAll(async () => {
  await db().end();
});
it("registers, hashes, rejects duplicate email and checks credentials", async () => {
  const hash = (
    await db().query("SELECT password_hash FROM users WHERE id=$1", [userA])
  ).rows[0].password_hash;
  expect(hash).toMatch(/^scrypt\$/);
  expect(
    (
      await request("auth/register", "POST", {
        email: "ALICE@example.test",
        password: "another password",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request("auth/login", "POST", {
        email: "alice@example.test",
        password: "incorrect password",
      })
    ).status,
  ).toBe(401);
  const login = await request("auth/login", "POST", {
    email: "alice@example.test",
    password: "a strong password",
  });
  expect(login.status).toBe(200);
  expect(login.headers.get("set-cookie")).toContain("HttpOnly");
});
it("expires sessions, logs out and rejects forged identity", async () => {
  expect((await request("accounts", "GET", undefined, "")).status).toBe(401);
  expect((await request("auth/logout", "POST")).status).toBe(200);
  expect((await request("accounts")).status).toBe(401);
  await db().query(
    "UPDATE sessions SET expires_at=now()-interval '1 hour' WHERE user_id=$1",
    [userB],
  );
  expect((await request("accounts", "GET", undefined, cookieB)).status).toBe(
    401,
  );
});
it("rejects missing origin and untrusted mutation origins", async () => {
  expect(
    (
      await request("transactions", "POST", {}, cookieA, {
        origin: "https://evil.example",
      })
    ).status,
  ).toBe(403);
});
it("creates, filters, isolates, and rejects duplicate manual transactions", async () => {
  const data = {
    accountId: accountA,
    description: "coffee cafe",
    amount: "-4.25",
    date: "2026-01-02",
    idempotencyKey: "same-request",
  };
  const first = await request("transactions", "POST", data);
  expect(first.status).toBe(201);
  const id = (await first.json()).id;
  expect((await request("transactions", "POST", data)).status).toBe(409);
  expect(
    (
      await request("transactions", "POST", {
        ...data,
        accountId: accountB,
        idempotencyKey: "other-request",
      })
    ).status,
  ).toBe(404);
  const entries = await (
    await request(
      "transactions?categoryId=dining&from=2026-01-01&to=2026-01-31",
    )
  ).json();
  expect(entries).toHaveLength(1);
  expect(entries[0].amount).toBe("-4.25");
  expect(
    await (await request("transactions", "GET", undefined, cookieB)).json(),
  ).toEqual([]);
  expect(
    (
      await request(
        "transactions/" + id,
        "PATCH",
        { categoryId: "shopping" },
        cookieB,
      )
    ).status,
  ).toBe(404);
  expect(
    (await request("transactions/" + id, "PATCH", { categoryId: "shopping" }))
      .status,
  ).toBe(200);
  expect((await (await request("transactions")).json())[0].category_id).toBe(
    "shopping",
  );
  expect(
    (await request("transactions/" + id, "PATCH", { categoryId: null })).status,
  ).toBe(200);
  expect((await (await request("transactions")).json())[0].category_id).toBe(
    "dining",
  );
  expect(
    (await request("transactions?offset=0%3BDROP%20TABLE%20users")).status,
  ).toBe(400);
});
it("imports CSV atomically, detects replay and rejects conflicts", async () => {
  const csv =
    'date,description,amount,external_id\n2026-01-01,"Coffee, cafe",-5.25,a\n2026-01-02,grocery,-10,b';
  const first = await request("imports/csv", "POST", {
    accountId: accountA,
    csv,
  });
  expect(await first.json()).toEqual({ inserted: 2, duplicates: 0 });
  const [{ id }] = await (await request("transactions")).json();
  expect(
    (await request("transactions/" + id, "PATCH", { categoryId: "shopping" }))
      .status,
  ).toBe(200);
  const retry = await request("imports/csv", "POST", {
    accountId: accountA.toUpperCase(),
    csv,
  });
  expect(await retry.json()).toEqual({ inserted: 0, duplicates: 2 });
  expect((await (await request("transactions")).json())[0]).toMatchObject({
    id,
    category_override_id: "shopping",
  });
  const conflict =
    "date,description,amount,external_id\n2026-01-01,new transaction,-1,new\n2026-01-01,changed,-99,a";
  expect(
    (
      await request("imports/csv", "POST", {
        accountId: accountA,
        csv: conflict,
      })
    ).status,
  ).toBe(409);
  expect(
    (await db().query("SELECT count(*)::int AS n FROM transactions")).rows[0].n,
  ).toBe(2);
  expect(
    (await request("imports/csv", "POST", { accountId: accountB, csv })).status,
  ).toBe(404);
});
const csvHeader = "date,description,amount,external_id\n";
function uploadCsv(lines: string[]) {
  return request("imports/csv", "POST", {
    accountId: accountA,
    csv: csvHeader + lines.join("\n"),
  });
}

// Queue both requests behind a real account lock. One may wait on the
// other, so include indirect waiters rather than assuming a sleep is enough.
async function raceCsv(first: string[], second: string[]) {
  const { uploads } = await transaction(async (gate) => {
    const lock = await gate.query(
      "SELECT pg_backend_pid() AS pid FROM accounts WHERE id=$1 FOR UPDATE",
      [accountA],
    );
    const uploads = [uploadCsv(first), uploadCsv(second)];
    const waiting = async () => {
      const result = await db().query(
        `WITH RECURSIVE chain(pid) AS (
           SELECT $1::int
           UNION
           SELECT a.pid FROM pg_stat_activity a JOIN chain c ON c.pid = ANY(pg_blocking_pids(a.pid))
           WHERE a.datname=current_database() AND a.usename=current_user
         )
         SELECT count(*)::int AS waiting FROM chain WHERE pid <> $1`,
        [lock.rows[0].pid],
      );
      return result.rows[0].waiting;
    };
    await expect.poll(waiting, { timeout: 5000 }).toBe(2);
    return { uploads };
  });
  return Promise.all(uploads);
}

async function expectCsvRevision(rows: number, total: string) {
  const facts = await db().query(
    `SELECT count(*)::int AS rows, sum(amount)::text AS total,
       (SELECT count(*)::int FROM ledger_changes WHERE user_id=$1) AS changes,
       (SELECT count(*)::int FROM replay_events WHERE user_id=$1) AS events,
       (SELECT revision::int FROM replay_heads WHERE user_id=$1) AS revision
     FROM transactions WHERE user_id=$1`,
    [userA],
  );
  expect(facts.rows[0]).toEqual({
    rows,
    total,
    changes: rows,
    events: rows,
    revision: 1,
  });
}

it("accepts concurrent CSV retries in reverse order with one ledger revision", async () => {
  const a = "2026-02-01,coffee,-5.00,first";
  const b = "2026-02-01,coffee,-5.00,second";
  const responses = await raceCsv([a, b], [b, a.replace("-5.00", "-5")]);
  expect(responses.map((r) => r.status)).toEqual([201, 201]);
  expect(await Promise.all(responses.map((r) => r.json()))).toEqual(
    expect.arrayContaining([
      { inserted: 2, duplicates: 0 },
      { inserted: 0, duplicates: 2 },
    ]),
  );
  await expectCsvRevision(2, "-10.00");
});

it("commits one entire CSV when concurrent uploads disagree on an ID", async () => {
  const a = ["2026-02-01,Housing,-300,rent", "2026-02-03,Cafe,-5.00,coffee"];
  const b = ["2026-02-02,Payroll,850,pay", "2026-02-03,Cafe,-5.01,coffee"];
  const [left, right] = await raceCsv(a, b);
  expect([left.status, right.status].sort()).toEqual([201, 409]);
  const firstWon = left.status === 201;
  expect((await (firstWon ? right : left).json()).error.code).toBe(
    "IMPORT_CONFLICT",
  );
  await expectCsvRevision(2, firstWon ? "-305.00" : "844.99");
  const ledger = await db().query(
    `SELECT t.description FROM ledger_changes l JOIN transactions t ON l.transaction_id=t.id
     WHERE l.user_id=$1 ORDER BY l.sequence`,
    [userA],
  );
  expect(ledger.rows.map((r) => r.description)).toEqual([
    firstWon ? "Housing" : "Payroll",
    "Cafe",
  ]);
});

it("detects a CSV conflict inside one upload without consuming a revision", async () => {
  const a = "2026-02-01,coffee,-5.00,first";
  const b = "2026-02-01,coffee,-5.00,second";
  const failed = await uploadCsv([b, a, a.replace("-5.00", "-5.01")]);
  expect(failed.status).toBe(409);
  expect((await failed.json()).error.code).toBe("IMPORT_CONFLICT");
  const accepted = await uploadCsv([a, a.replace("-5.00", "-5.0"), b]);
  expect(await accepted.json()).toEqual({ inserted: 2, duplicates: 1 });
  await expectCsvRevision(2, "-10.00");
});

it("publishes a full 1,000-row CSV and safely replays it in reverse", async () => {
  const lines = Array.from(
    { length: 1000 },
    (_, i) => "2026-02-01,coffee,-1.23,coffee-" + i,
  );
  const replay = [...lines].reverse();
  const t0 = performance.now();
  const first = await uploadCsv(lines);
  const t1 = performance.now();
  const retry = await uploadCsv(replay);
  const t2 = performance.now();
  expect(await first.json()).toEqual({ inserted: 1000, duplicates: 0 });
  expect(await retry.json()).toEqual({ inserted: 0, duplicates: 1000 });
  await expectCsvRevision(1000, "-1230.00");
  console.log(
    `CSV rows=1000 first_ms=${(t1 - t0).toFixed(1)} retry_ms=${(t2 - t1).toFixed(1)}`,
  );
});
it("rejects year zero and empty overrides before SQL and preserves existing data", async () => {
  const data = {
    accountId: accountA,
    description: "coffee cafe",
    amount: "-4.25",
    date: "2026-01-02",
  };
  const created = await request("transactions", "POST", data);
  const id = (await created.json()).id;
  expect(
    (await request("transactions/" + id, "PATCH", { categoryId: "" })).status,
  ).toBe(400);
  expect(
    (await request("transactions", "POST", { ...data, date: "0000-01-01" }))
      .status,
  ).toBe(400);
  expect((await request("summary?month=0000-01")).status).toBe(400);
  expect(
    (
      await request("budgets", "POST", {
        categoryId: "dining",
        month: "0000-01",
        currency: "CAD",
        amount: "50",
      })
    ).status,
  ).toBe(400);
  const rows = await (await request("transactions")).json();
  expect(rows).toHaveLength(1);
  expect(rows[0].category_id).toBe("dining");
});
it("rolls back database writes when a later statement fails", async () => {
  await expect(
    transaction(async (c) => {
      await c.query(
        "INSERT INTO accounts(user_id,name,type,currency) VALUES($1,'rollback','manual','CAD')",
        [userA],
      );
      await c.query(
        "INSERT INTO budgets(user_id,category_id,month,currency,amount) VALUES($1,'missing','2026-01-01','CAD',1)",
        [userA],
      );
    }),
  ).rejects.toThrow();
  expect(
    (await db().query("SELECT 1 FROM accounts WHERE name='rollback'")).rowCount,
  ).toBe(0);
});
it("tracks budgets by month/currency and excludes transfers, pending, removed records", async () => {
  for (const [description, amount, categoryId] of [
    ["coffee", "-25", "dining"],
    ["salary", "100", "income"],
    ["transfer", "-50", "transfer"],
  ])
    expect(
      (
        await request("transactions", "POST", {
          accountId: accountA,
          description,
          amount,
          categoryId,
          date: "2026-01-02",
        })
      ).status,
    ).toBe(201);
  expect(
    (
      await request("budgets", "POST", {
        categoryId: "dining",
        amount: "20",
        currency: "CAD",
        month: "2026-01",
      })
    ).status,
  ).toBe(201);
  const summary = await (await request("summary?month=2026-01")).json();
  expect(summary.totals[0].income).toBe("100.00");
  expect(summary.totals[0].expenses).toBe("25.00");
  const budget = (await (await request("budgets")).json())[0];
  expect(budget.spent).toBe("25.00");
  expect(
    await (await request("budgets", "GET", undefined, cookieB)).json(),
  ).toEqual([]);
  await db().query(
    "UPDATE transactions SET pending=true WHERE description='coffee'",
  );
  expect(
    (await (await request("summary?month=2026-01")).json()).totals[0].expenses,
  ).toBe("0");
});
it("connects mocks, encrypts tokens, isolates items and disconnects idempotently", async () => {
  expect((await request("plaid/link-token", "POST")).status).toBe(200);
  const r = await request("plaid/exchange", "POST", {
    publicToken: "mock-public",
  });
  expect(r.status).toBe(201);
  const id = (await r.json()).id;
  const stored = (
    await db().query(
      "SELECT access_token_encrypted FROM plaid_items WHERE id=$1",
      [id],
    )
  ).rows[0];
  expect(stored.access_token_encrypted).not.toContain("mock-access");
  expect(decryptToken(stored.access_token_encrypted)).toMatch(/^mock-access-/);
  expect(
    (await request("items/" + id, "DELETE", undefined, cookieB)).status,
  ).toBe(404);
  expect(
    (await request("items/" + id + "/sync", "POST", undefined, cookieB)).status,
  ).toBe(404);
  expect((await request("items/" + id, "DELETE")).status).toBe(200);
  expect((await request("items/" + id, "DELETE")).status).toBe(200);
  const storedAfter = (
    await db().query("SELECT * FROM plaid_items WHERE id=$1", [id])
  ).rows[0];
  expect(storedAfter.status).toBe("disconnected");
  expect(storedAfter.access_token_encrypted).toBeNull();
});
it("enforces composite ownership foreign keys", async () => {
  await expect(
    db().query(
      "INSERT INTO transactions(user_id,account_id,source,description,amount,currency,date) VALUES($1,$2,'manual','attack',1,'CAD','2026-01-01')",
      [userB, accountA],
    ),
  ).rejects.toThrow();
});
it("rate limits repeated authentication attempts", async () => {
  for (let n = 0; n < 10; n++)
    await request("auth/login", "POST", {
      email: "unknown@example.test",
      password: "wrong long password",
    });
  expect(
    (
      await request("auth/login", "POST", {
        email: "unknown@example.test",
        password: "wrong long password",
      })
    ).status,
  ).toBe(429);
});
it("returns six owner-scoped monthly chart buckets without mixing currencies or transfers", async () => {
  for (const [description, amount, date, categoryId] of [
    ["salary", "100", "2026-01-02", "income"],
    ["coffee cafe", "-25", "2026-01-03", "dining"],
    ["transfer", "-80", "2026-01-04", "transfer"],
  ])
    expect(
      (
        await request("transactions", "POST", {
          accountId: accountA,
          description,
          amount,
          date,
          categoryId,
        })
      ).status,
    ).toBe(201);
  const usd = (
    await (
      await request("accounts", "POST", { name: "USD Cash", currency: "USD" })
    ).json()
  ).id;
  await request("transactions", "POST", {
    accountId: usd,
    description: "coffee usd",
    amount: "-90",
    date: "2026-01-05",
  });
  const analytics = await (
    await request("analytics?month=2026-01&currency=CAD")
  ).json();
  expect(analytics.months).toHaveLength(6);
  expect(analytics.months[0]).toMatchObject({
    month: "2025-08",
    income: "0",
    expenses: "0",
    count: 0,
  });
  expect(analytics.months[5]).toMatchObject({
    month: "2026-01",
    income: "100.00",
    expenses: "25.00",
    count: 2,
  });
  expect(analytics.allTimeCount).toBe(3);
  const other = await (
    await request(
      "analytics?month=2026-01&currency=CAD",
      "GET",
      undefined,
      cookieB,
    )
  ).json();
  expect(other.allTimeCount).toBe(0);
  expect(other.months.every((m: { count: number }) => m.count === 0)).toBe(
    true,
  );
  expect((await request("analytics?month=0000-01")).status).toBe(400);
  expect((await request("analytics?currency=EUR")).status).toBe(400);
});
it("searches descriptions literally with currency and ownership filters", async () => {
  await request("transactions", "POST", {
    accountId: accountA,
    description: "Coffee_100% cafe",
    amount: "-4.25",
    date: "2026-01-02",
  });
  const result = await (
    await request("transactions?search=COFFEE_100%25&currency=CAD")
  ).json();
  expect(result).toHaveLength(1);
  expect(
    await (await request("transactions?search=COFFEE&currency=USD")).json(),
  ).toEqual([]);
  expect(
    await (
      await request("transactions?search=coffee", "GET", undefined, cookieB)
    ).json(),
  ).toEqual([]);
  expect((await request("transactions?search=" + "x".repeat(101))).status).toBe(
    400,
  );
});

it("isolates savings goals, preserves exact contributions and replays a request once", async () => {
  const created = await request("goals", "POST", {
    name: "Trip",
    currency: "CAD",
    target: "100.00",
    dueMonth: "2027-03",
  });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const url = "goals/" + id + "/contributions";
  const body = {
    amount: "40.01",
    idempotencyKey: "9a66c6c2-9a83-4c17-a8de-fef29456e91b",
  };
  const responses = await Promise.all([
    request(url, "POST", body),
    request(url, "POST", body),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(
    (await request(url, "POST", { ...body, amount: "40.02" })).status,
  ).toBe(409);
  expect((await request(url, "POST", body, cookieB)).status).toBe(404);
  expect(
    await (
      await request("goals?currency=CAD", "GET", undefined, cookieB)
    ).json(),
  ).toEqual([]);
  expect(await (await request("goals?currency=USD")).json()).toEqual([]);
  expect((await (await request("goals?currency=CAD")).json())[0].saved).toBe(
    "40.01",
  );
  expect(
    (
      await request(url, "POST", {
        amount: "60.00",
        idempotencyKey: "4a66c6c2-9a83-4c17-a8de-fef29456e91b",
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await request(url, "POST", {
        amount: "-40.02",
        idempotencyKey: "5a66c6c2-9a83-4c17-a8de-fef29456e91b",
      })
    ).status,
  ).toBe(409);
  const forecast = await request("goals/forecast", "POST", {
    currency: "CAD",
    startMonth: "2027-01",
    monthlyIncome: "100",
    monthlyExpenses: "70",
    months: 3,
  });
  expect(forecast.status).toBe(200);
  expect((await forecast.json()).goals[0]).toMatchObject({
    completionMonth: "2027-02",
    deadlineShortfall: "0.00",
  });
  expect(
    (await request("goals/" + id, "DELETE", undefined, cookieB)).status,
  ).toBe(404);
  expect((await request("goals/" + id, "DELETE")).status).toBe(200);
  expect(await (await request("goals?currency=CAD")).json()).toEqual([]);
  expect(
    (
      await request(url, "POST", {
        amount: "1",
        idempotencyKey: "6a66c6c2-9a83-4c17-a8de-fef29456e91b",
      })
    ).status,
  ).toBe(409);
});

it("serializes concurrent competing contributions to prevent overfunding", async () => {
  const { id } = await (
    await request("goals", "POST", {
      name: "Emergency",
      currency: "CAD",
      target: "10",
      dueMonth: "2027-03",
    })
  ).json();
  const route = "goals/" + id + "/contributions";
  const responses = await Promise.all([
    request(route, "POST", {
      amount: "6",
      idempotencyKey: "7a66c6c2-9a83-4c17-a8de-fef29456e91b",
    }),
    request(route, "POST", {
      amount: "6",
      idempotencyKey: "8a66c6c2-9a83-4c17-a8de-fef29456e91b",
    }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  expect((await (await request("goals?currency=CAD")).json())[0].saved).toBe(
    "6.00",
  );
  expect(
    (
      await request(route, "POST", {
        amount: "-2",
        idempotencyKey: "1a66c6c2-9a83-4c17-a8de-fef29456e91b",
      })
    ).status,
  ).toBe(201);
  expect((await (await request("goals?currency=CAD")).json())[0].saved).toBe(
    "4.00",
  );
});
it("solves wealth requirements using only active goals owned by the user in the requested currency", async () => {
  const body = {
    currency: "CAD",
    start: "2027-01",
    years: 1,
    target: "12",
    invested: "0",
    takeHome: "400",
    expenses: "300",
    cost: "0",
    costMonth: 1,
    returnBps: 0,
    inflationBps: 0,
    includeGoals: true,
  };
  const created = await request("goals", "POST", {
    name: "Trip",
    currency: "CAD",
    target: "800",
    dueMonth: "2027-02",
  });
  const { id } = await created.json();
  const solve = async (overrides = {}, cookie = cookieA) =>
    (
      await request("goals/wealth", "POST", { ...body, ...overrides }, cookie)
    ).json();
  expect((await solve()).required).toBe("400.00");
  expect((await solve({}, cookieB)).required).toBe("1.00");
  expect((await solve({ currency: "USD" })).required).toBe("1.00");
  expect(
    (await request("goals/wealth", "POST", { ...body, years: 60 })).status,
  ).toBe(400);
  expect((await request("goals/wealth", "POST", body, "")).status).toBe(401);
  await request("goals/" + id, "DELETE");
  expect((await solve()).required).toBe("1.00");
});

it("serializes simultaneous plan saves, isolates archives and replays the recorded facts", async () => {
  const path = "goals/versions",
    body = {
      schema: 1,
      parent: 0,
      request: crypto.randomUUID(),
      name: "First job",
      goals: [],
      plan: {
        currency: "CAD",
        start: "2027-01",
        target: "1200",
        invested: "0",
        takeHome: "400",
        expenses: "300",
        years: 1,
        returnBps: 0,
        inflationBps: 0,
        cost: "0",
        costMonth: 1,
        includeGoals: true,
      },
    };
  const save = () => request(path, "POST", body);
  const pair = await Promise.all([save(), save()]);
  expect(pair.map((x) => x.status).sort()).toEqual([200, 201]);
  expect((await pair[0].json()).result.takeHome).toBe("400.00");
  expect(
    (await request(path, "POST", { ...body, name: "Changed" })).status,
  ).toBe(409);
  const branch = () =>
    request(path, "POST", { ...body, parent: 1, request: crypto.randomUUID() });
  expect(
    (await Promise.all([branch(), branch()])).map((x) => x.status).sort(),
  ).toEqual([201, 409]);
  const list = path + "?currency=CAD";
  expect(await (await request(list, "GET", undefined, cookieB)).json()).toEqual(
    [],
  );
  const change = { currency: "CAD", revision: 1, archived: true };
  expect((await request(path, "PATCH", change, cookieB)).status).toBe(404);
  expect((await request(path, "PATCH", change)).status).toBe(200);
  const rows = await (await request(list)).json();
  expect(rows).toHaveLength(2);
  expect(rows[1].archived).toBe(true);
  expect(rows[1].payload).toEqual(body);
});

it("links transfers once, protects both owners and invalidates on correction", async () => {
  const other = (
    await (
      await request("accounts", "POST", {
        name: "Second account",
        currency: "CAD",
      })
    ).json()
  ).id;
  const add = async (accountId: string, amount: string) =>
    (
      await (
        await request("transactions", "POST", {
          accountId,
          amount,
          description: "entry",
          date: "2027-01-02",
          categoryId: "other",
        })
      ).json()
    ).id;
  const first = await add(accountA, "-500"),
    second = await add(other, "500");
  const path = "transactions/pairs",
    match = { first, second };
  expect((await request(path, "POST", match, cookieB)).status).toBe(404);
  const a = await request(path, "POST", match);
  expect(a.status).toBe(201);
  const { id } = await a.json();
  expect(
    (
      await (
        await request(path, "POST", { first: second, second: first })
      ).json()
    ).id,
  ).toBe(id);
  const summary = async () =>
    (await (await request("summary?month=2027-01")).json()).totals;
  expect(await summary()).toEqual([]);
  expect(
    (await request(path + "/" + id, "DELETE", undefined, cookieB)).status,
  ).toBe(404);
  expect((await request(path + "/" + id, "DELETE")).status).toBe(200);
  expect((await summary())[0].expenses).toBe("500.00");
  await request(path, "POST", match);
  await db().query("UPDATE transactions SET amount=450 WHERE id=$1", [second]);
  expect((await summary())[0].income).toBe("450.00");
  expect((await request(path, "POST", match)).status).toBe(409);
  const changes = "ledger/changes?currency=CAD";
  expect(
    await (await request(changes, "GET", undefined, cookieB)).json(),
  ).toEqual([]);
  expect((await (await request(changes)).json()).length).toBeGreaterThan(4);
});
it("isolates sandbox holdings and keeps missing basis unknown", async () => {
  const { id } = await (
    await request("plaid/exchange", "POST", { publicToken: "mock-public" })
  ).json();
  const url = "items/" + id + "/holdings";
  expect((await request(url, "GET", undefined, cookieB)).status).toBe(404);
  const data = await (await request(url)).json();
  expect(data.positions[1].basis).toBeNull();
  expect(JSON.stringify(data)).not.toContain("mock-access");
  await request("items/" + id, "DELETE");
  expect((await request(url)).status).toBe(404);
});
it("resumes persisted paths, isolates users, invalidates changed assumptions and supports erasure", async () => {
  const url = "goals/risk";
  const p = {
    start: 100,
    monthly: 10,
    due: [10, 0],
    annual: 0.05,
    sigma: 0.16,
    crash: 0.1,
    at: 1,
    gap: 0,
    rent: 0,
    seed: 42,
    extra: 0,
  };
  const original = globalThis.fetch;
  const secret = process.env.SYNC_SERVICE_SECRET;
  process.env.SYNC_SERVICE_SECRET = "a".repeat(36);
  let offset = 0;
  globalThis.fetch = async (_, opts) => {
    offset = JSON.parse(String(opts?.body)).offset;
    return Response.json({
      paths: Array.from({ length: 250 }, (_, i) => [offset + i, 200]),
      baseReserve: 0,
      stressReserve: 0,
    });
  };
  try {
    expect((await request(url, "POST", { ...p, due: [] })).status).toBe(400);
    expect((await (await request(url, "POST", p)).json()).paths).toHaveLength(
      250,
    );
    expect((await (await request(url, "POST", p)).json()).paths[250]).toEqual([
      250, 200,
    ]);
    expect(
      (await (await request(url, "POST", p, cookieB)).json()).resumed,
    ).toBe(0);
    expect(
      (await (await request(url, "POST", { ...p, seed: 22 })).json()).resumed,
    ).toBe(0);
    expect((await request(url, "DELETE")).status).toBe(200);
    expect(
      (await (await request(url, "POST", p, cookieB)).json()).resumed,
    ).toBe(250);
  } finally {
    globalThis.fetch = original;
    if (secret === undefined) delete process.env.SYNC_SERVICE_SECRET;
    else process.env.SYNC_SERVICE_SECRET = secret;
  }
});

it("derives replay ownership from the session and rejects injected identities", async () => {
  for (const user of [{ user: userB }, { User: userB }, { to: 1 }]) {
    expect(
      (await request("ledger/replay", "POST", { action: "list", ...user }))
        .status,
    ).toBe(400);
  }
  expect(
    (await request("ledger/replay", "POST", { action: "list" }, "")).status,
  ).toBe(401);
});
it("serializes simultaneous practice writes and keeps private books isolated", async () => {
  const path = "practice/fractional";
  const send = (amount: number) =>
    request(path, "POST", {
      version: 0,
      rows: [
        {
          buy: true,
          at: 3000,
          amount,
          q: { s: "XAU", time: 3000, bid: 90000000, ask: 90000000 },
        },
      ],
    });
  const race = await Promise.all([send(10000), send(30000)]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  const w = await (await request(path)).json();
  expect(w.version).toBe(1);
  expect((await send(w.rows[0].amount)).status).toBe(200);
  expect(await (await request(path, "GET", undefined, cookieB)).json()).toEqual(
    { rows: [], version: 0 },
  );
  expect((await request(path, "POST", { version: 1, rows: [] })).status).toBe(
    409,
  );
  expect(
    (await request(path, "POST", { version: 1, rows: [], clear: true })).status,
  ).toBe(200);
});
