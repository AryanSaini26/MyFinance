import { books, preparePractice } from "./practice";
import { z } from "zod/v4";
import { deriveBudget, type FollowPlan } from "./ledger-plan";
import type { Book } from "./bank";
import { bankService } from "./bank-service";
import { simulate } from "./planning";
import { savePlan, snapshot } from "./revisions";
import { statement } from "./statement";
import { feed } from "./sources";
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
const answer = (x: unknown, status = 200) =>
  Response.json(x, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const error = (message: string, status = 400) =>
  answer({ error: { message } }, status);
const stale = () =>
  error("Newer data exists. Refresh and retry your change.", 409);
const sheet = z.strictObject({
  request: z.string().uuid().optional(),
  text: z.string().max(450000),
  rules: z.string().max(12000),
  limits: z.string().max(12000),
  roll: z.boolean(),
  version: z.number().int().nonnegative(),
});
export async function route(
  req: Request,
  db: D1Database | undefined,
  owner: string | null,
): Promise<Response> {
  const u = new URL(req.url),
    path = u.pathname.slice(5),
    m = req.method;
  if (path === "goals/rates" && m === "GET") {
    try {
      return answer(await feed());
    } catch {
      return error("Rates unavailable. Try again later.", 503);
    }
  }
  if (path === "check" && m === "GET" && db && !owner) {
    const nonce = "check-" + crypto.randomUUID();
    const invoke = async (path: string, body?: unknown) =>
      route(
        new Request(u.origin + "/api/" + path, {
          method: body ? "POST" : "GET",
          headers: { "content-type": "application/json", origin: u.origin },
          body: JSON.stringify(body),
        }),
        db,
        nonce,
      );
    try {
      const goals = await (await invoke("goals")).json();
      const draft = {
        schema: 1,
        name: "Health check",
        parent: 0,
        request: crypto.randomUUID(),
        plan: {
          currency: "CAD",
          start: "2027-01",
          years: 18,
          returnBps: 500,
          inflationBps: 0,
          invested: "25000",
          target: "1000000",
          cost: "0",
          costMonth: 12,
          takeHome: "6000",
          expenses: "3500",
          includeGoals: true,
        },
        goals,
      };
      const write = (await invoke("goals/versions", draft)).status;
      const retry = (await invoke("goals/versions", draft)).status;
      const rows = (await (await invoke("goals/versions")).json()) as {
        result?: { takeHome?: string };
      }[];
      const p = {
        start: 10000,
        monthly: 2500,
        rent: 100,
        extra: 0,
        gap: 2,
        annual: 0.05,
        sigma: 0.2,
        at: 10,
        crash: 0.3,
        due: Array(216).fill(0),
        seed: 234,
      };
      const one = (await (await invoke("goals/risk", p)).json()) as {
        paths?: unknown[];
        resumed?: boolean;
      };
      const two = (await (await invoke("goals/risk", p)).json()) as {
        paths?: unknown[];
        resumed?: boolean;
      };
      const sync = async (body?: unknown) => {
        const response = await bankService(
          new Request(u.origin + "/api/bank", {
            method: body ? "POST" : "GET",
            headers: { origin: u.origin, "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }),
          { DB: db },
          nonce,
        );
        if (!response.ok) throw Error("Ledger self-check failed");
        return (await response.json()) as {
          version: number;
          book: Book;
          follow?: FollowPlan;
        };
      };
      const batch = {
        op: "import",
        version: 0,
        items: [
          {
            id: "test",
            account: "Test",
            amount: "-1.25",
            category: "",
            day: "2026-12-01",
            memo: "Test",
            pending: false,
          },
        ],
      };
      const first = await sync(batch);
      const repeated = await sync({ ...batch, version: first.version });
      await sync({
        op: "check",
        version: repeated.version,
        check: {
          account: "Test",
          from: "2026-12-01",
          to: "2026-12-31",
          opening: "2",
          closing: "0.75",
        },
      });
      const verified = await sync();
      await sync({
        op: "follow",
        version: verified.version,
        follow: {
          base: { plan: draft.plan, goals, name: draft.name },
          months: 3,
          partial: false,
        },
      });
      const linked = await sync();
      if (
        !linked.follow ||
        deriveBudget(linked.book, linked.follow, "2027-01-01").budget
          ?.expenses !== "1.25"
      )
        throw Error("Missing linked expense");
      const corrected = await sync({
        ...batch,
        version: linked.version,
        items: [{ ...batch.items[0], amount: "-1.30" }],
      });
      if (
        !corrected.follow ||
        deriveBudget(corrected.book, corrected.follow, "2027-01-01").budget
      )
        throw Error("Variance failed to hold plan");
      const restored = await sync({ ...batch, version: corrected.version });
      if (
        !restored.follow ||
        deriveBudget(restored.book, restored.follow, "2027-01-01").budget
          ?.expenses !== "1.25"
      )
        throw Error("Plan did not recover");
      return answer({
        bank: {
          linkedPlan: true,
          varianceHeld: true,
          recovery: true,
          rows: verified.book.rows.length,
          retry: first.version === repeated.version,
          checks: verified.book.checks?.length,
        },
        write,
        retry,
        count: rows.length,
        required: rows[0]?.result?.takeHome,
        firstBatch: one?.paths?.length,
        secondBatch: two?.paths?.length,
        resumed: two?.resumed,
      });
    } finally {
      await db.batch([
        db.prepare("DELETE FROM versions WHERE owner=?").bind(nonce),
        db.prepare("DELETE FROM records WHERE owner=?").bind(nonce),
      ]);
    }
  }
  if (!owner)
    return error(
      "Private storage requires a signed-in account. Use the hosted link.",
      401,
    );
  if (path === "session" && m === "GET") {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("MyFinance paper session / " + owner),
    );
    return answer({
      scope: Array.from(new Uint8Array(hash))
        .map((x) => x.toString(16).padStart(2, "0"))
        .join(""),
    });
  }
  if (!db) return error("Database unavailable.", 503);
  if (
    m !== "GET" &&
    (![
      u.origin,
      "https://myfinance-wealth-studio.aryansaini2626.chatgpt.site",
    ].includes(req.headers.get("origin") ?? "") ||
      req.headers.get("sec-fetch-site") === "cross-site")
  )
    return error("Origin mismatch", 403);
  const query = (sql: string, ...values: (string | number)[]) =>
    db.prepare(sql).bind(owner, ...values);
  const timestamp = new Date().toISOString();
  let body: unknown;
  if (m === "PATCH" || m === "POST") {
    if (!req.headers.get("content-type")?.includes("application/json"))
      return error("JSON required");
    if (Number(req.headers.get("content-length")) > 600000)
      return error("File too large", 413);
    try {
      const text = await req.text();
      if (text.length > 600000) return error("File too large", 413);
      body = JSON.parse(text);
    } catch {
      return error("Check the input.");
    }
  }
  const record = async (kind: string) =>
    query(
      "SELECT version,data,created FROM records WHERE owner=? AND currency='CAD' AND kind=?",
      kind,
    ).first<{ version: number; data: string; created: string }>();
  const update = async (kind: string, version: number, data: unknown) => {
    const payload = JSON.stringify(data);
    const res = version
      ? await db
          .prepare(
            "UPDATE records SET version=version+1,data=?,created=? WHERE owner=? AND currency='CAD' AND kind=? AND version=?",
          )
          .bind(payload, timestamp, owner, kind, version)
          .run()
      : await query(
          "INSERT OR IGNORE INTO records (owner,currency,kind,version,data,created) VALUES (?,'CAD',?,1,?,?)",
          kind,
          payload,
          timestamp,
        ).run();
    return res.meta.changes === 1;
  };
  try {
    if (path.startsWith("practice/") && books.includes(path.slice(9))) {
      const kind = path.slice(9);
      const current = await query(
        "SELECT version,data FROM records WHERE owner=? AND currency='USD' AND kind=?",
        kind,
      ).first<{ version: number; data: string }>();
      const version = current?.version ?? 0,
        rows = JSON.parse(current?.data ?? "[]");
      if (m === "GET") return answer({ rows, version });
      if (m !== "POST") return error("Method not allowed", 405);
      const data = preparePractice(kind, body, version, rows);
      if (data === "invalid") return error("Check history and input limits.");
      if (data === "conflict") return stale();
      if (data === "same") return answer({ version });
      const payload = JSON.stringify(data);
      const res = version
        ? await db
            .prepare(
              "UPDATE records SET version=version+1,data=?,created=? WHERE owner=? AND currency='USD' AND kind=? AND version=?",
            )
            .bind(payload, timestamp, owner, kind, version)
            .run()
        : await query(
            "INSERT OR IGNORE INTO records(owner,currency,kind,version,data,created) VALUES (?,'USD',?,1,?,?)",
            kind,
            payload,
            timestamp,
          ).run();
      return res.meta.changes === 1
        ? answer({ version: version + 1 })
        : stale();
    }
    if (path === "goals" && m === "GET") {
      const row = await query(
        "SELECT payload FROM versions WHERE owner=? AND currency='CAD' ORDER BY revision DESC LIMIT 1",
      ).first<{ payload: string }>();
      return answer(
        row
          ? JSON.parse(row.payload).goals
          : [
              {
                id: "0",
                name: "Travel",
                target: "4800",
                saved: "1200",
                due_month: "2027-08",
              },
              {
                id: "1",
                name: "Home deposit",
                target: "50000",
                saved: "15000",
                due_month: "2031-12",
              },
            ],
      );
    }
    if (path === "goals/versions") {
      if (m === "GET") {
        const before = z.coerce
          .number()
          .int()
          .positive()
          .parse(u.searchParams.get("before") ?? 2147483647);
        const rows = await query(
          "SELECT revision,payload,result,created,archived FROM versions WHERE owner=? AND currency='CAD' AND revision<? ORDER BY revision DESC LIMIT 20",
          before,
        ).all<{
          revision: number;
          payload: string;
          result: string;
          created: string;
          archived: number;
        }>();
        return answer(
          rows.results.map((x) => ({
            ...x,
            payload: JSON.parse(x.payload),
            result: JSON.parse(x.result),
            archived: !!x.archived,
          })),
        );
      }
      if (m === "PATCH") {
        const b = z
          .object({
            revision: z.number().int().positive(),
            archived: z.boolean(),
          })
          .parse(body);
        const res = await db
          .prepare(
            "UPDATE versions SET archived=? WHERE owner=? AND currency='CAD' AND revision=?",
          )
          .bind(+b.archived, owner, b.revision)
          .run();
        return res.meta.changes
          ? answer({ saved: true })
          : error("Missing revision", 404);
      }
      if (m === "POST") {
        const b = savePlan.parse(body);
        if (b.plan.currency !== "CAD") return error("Use a CAD plan");
        const row = snapshot(b),
          payload = JSON.stringify(b);
        const written = await query(
          "INSERT OR IGNORE INTO versions(owner,currency,revision,request,payload,result,created) SELECT ?,'CAD',?,?,?,?,? WHERE ?=(SELECT COALESCE(MAX(revision),0) FROM versions WHERE owner=? AND currency='CAD')",
          row.revision,
          b.request,
          payload,
          JSON.stringify(row.result),
          row.created,
          b.parent,
          owner,
        ).run();
        if (!written.meta.changes) {
          const prior = await query(
            "SELECT payload FROM versions WHERE owner=? AND currency='CAD' AND request=?",
            b.request,
          ).first<{ payload: string }>();
          if (prior?.payload !== payload) return stale();
        }
        return answer({ revision: row.revision });
      }
    }
    if (path === "goals/risk" && m === "POST") {
      const p = input.parse(body),
        prior = await record("risk");
      const last = prior ? JSON.parse(prior.data) : null;
      const prev =
        last && JSON.stringify(last.p) === JSON.stringify(p)
          ? last.result
          : null;
      const offset = prev?.paths.length ?? 0;
      if (offset === 2000) return answer({ ...prev, resumed: offset });
      const result = simulate(p, offset, 250);
      result.paths = [...(prev?.paths ?? []), ...result.paths];
      if (!(await update("risk", prior?.version ?? 0, { p, result })))
        return stale();
      return answer({ ...result, resumed: offset });
    }
    if (path === "sheet" || path === "transactions") {
      if (m === "GET") {
        const row = await record("sheet");
        if (row && JSON.parse(row.data).deleted)
          return answer(
            path === "transactions"
              ? []
              : { version: row.version, deleted: true },
          );
        if (path === "transactions") {
          if (!row) return answer([]);
          const x = JSON.parse(row.data);
          return answer(
            statement(x.text, x.rules, x.limits)
              .rows.slice(0, 100)
              .map((row) => {
                const copy: Partial<typeof row> = { ...row };
                delete copy.split;
                return copy;
              }),
          );
        }
        return answer(
          row
            ? { ...JSON.parse(row.data), version: row.version }
            : { version: 0 },
        );
      }
      if (m === "POST" && path === "sheet") {
        const { version, ...b } = sheet.parse(body);
        try {
          statement(b.text, b.rules, b.limits);
        } catch {
          return error("Check the statement rows, categories and limits.");
        }
        if (!(await update("sheet", version, b))) {
          // Recover a lost response only for the same write at the same revision.
          const current = await record("sheet");
          if (
            !b.request ||
            current?.version !== version + 1 ||
            current.data !== JSON.stringify(b)
          )
            return stale();
        }
        return answer({ version: version + 1 });
      }
      if (m === "DELETE" && path === "sheet") {
        const token = u.searchParams.get("version");
        if (
          !token ||
          !/^[1-9]\d*$/.test(token) ||
          !Number.isSafeInteger(Number(token))
        )
          return error("Review the saved version before deleting.", 428);
        const version = Number(token);
        const current = await record("sheet");
        if (!current) return stale();
        if (JSON.parse(current.data).deleted) {
          if (current.version !== version + 1) return stale();
          return answer({ ok: true, version: current.version });
        }
        // Retain only a revision marker. Recreating a sheet must never reset
        // the counter and make an older tab's edits current again.
        if (!(await update("sheet", version, { deleted: true })))
          return stale();
        return answer({ ok: true, version: version + 1 });
      }
    }
    if (path === "storage" && m === "GET") {
      const rows = await query(
        "SELECT kind,version,created FROM records WHERE owner=? AND NOT (kind='sheet' AND data='{\"deleted\":true}')",
      ).all();
      const versions = await query(
        "SELECT count(*) AS count,max(created) AS updated FROM versions WHERE owner=? AND currency='CAD'",
      ).first();
      return answer({ records: rows.results, versions });
    }
    if (m === "DELETE" && ["goals/risk", "storage"].includes(path)) {
      if (path === "storage") {
        const bank = await record("bank");
        if (bank && JSON.parse(bank.data).access)
          return error("Disconnect the bank in Bank sync first.", 409);
        await db.batch([
          query("DELETE FROM versions WHERE owner=?"),
          query("DELETE FROM records WHERE owner=?"),
        ]);
      } else
        await query(
          "DELETE FROM records WHERE owner=? AND kind=?",
          "risk",
        ).run();
      return answer({ ok: true });
    }
    return error("Unknown route", 404);
  } catch (e) {
    return e instanceof z.ZodError
      ? error("Check amounts, dates and input limits.")
      : error("Storage request failed. Check the draft and retry.", 503);
  }
}
