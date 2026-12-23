import { followPlan, type FollowPlan } from "./ledger-plan";
import { z } from "zod/v4";
import {
  period,
  checkPeriod,
  entry,
  reconcile,
  adjust,
  blank,
  log,
  type Book,
  type Feed,
  type Entry,
} from "./bank";
type Setup = {
  DB?: D1Database;
  PLAID_ENV?: string;
  PLAID_CLIENT_ID?: string;
  PLAID_SECRET?: string;
  BANK_DATA_KEY?: string;
};
type State = {
  auto?: boolean;
  follow?: FollowPlan;
  book: Book;
  cursor?: string;
  stage?: Feed & { next: string; pages: number };
  access?: string;
  link?: string;
  mode?: string;
  updated?: string;
};
export type BankView = {
  scope: string;
  auto?: boolean;
  follow?: FollowPlan;
  book: Book;
  version: number;
  configured: string;
  connected: boolean;
  linking: boolean;
  pages: number;
  updated?: string;
  message?: string;
  url?: string;
};
const input = z.strictObject({
  op: z.enum([
    "follow",
    "pause",
    "auto",
    "check",
    "import",
    "pair",
    "unpair",
    "category",
    "exclude",
    "include",
    "start",
    "finish",
    "sync",
    "unlink",
    "cancel",
    "clear",
  ]),
  scope: z.string().length(64).optional(),
  version: z.number().int().min(0),
  id: z.string().max(60).optional(),
  value: z.string().max(100).optional(),
  follow: followPlan.optional(),
  auto: z.boolean().optional(),
  check: period.optional(),
  items: z.array(entry).min(1).max(5000).optional(),
});
const safe = (d: unknown, status = 200) =>
  Response.json(d, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const err = (message: string, status = 400) =>
  safe({ error: { message } }, status);
class ProviderError extends Error {}
class Mutation extends Error {}
const bytes = (v: string) => new TextEncoder().encode(v);
const encode = (v: Uint8Array) =>
  btoa(Array.from(v, (x) => String.fromCharCode(x)).join(""));
const decode = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
async function protect(
  value: string,
  env: Setup,
  owner: string,
  encrypt: boolean,
) {
  const key = await crypto.subtle.importKey(
    "raw",
    decode(env.BANK_DATA_KEY!),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const [iv, content] = encrypt
    ? [crypto.getRandomValues(new Uint8Array(12)), bytes(value)]
    : value.split(".").map(decode);
  const params = {
    name: "AES-GCM",
    iv,
    additionalData: bytes(owner + "|" + env.PLAID_ENV),
  };
  if (encrypt)
    return (
      encode(iv) +
      "." +
      encode(new Uint8Array(await crypto.subtle.encrypt(params, key, content)))
    );
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(params, key, content),
  );
}
type PlaidEntry = Record<string, unknown> & {
  personal_finance_category?: { primary?: string };
};
type PlaidResponse = {
  error_code?: string;
  link_sessions?: {
    results?: { item_add_results?: { public_token?: string }[] };
  }[];
  access_token?: string;
  hosted_link_url?: string;
  link_token?: string;
  added?: PlaidEntry[];
  modified?: PlaidEntry[];
  removed?: { transaction_id: string }[];
  next_cursor?: string;
  has_more?: boolean;
};
async function plaid(
  env: Setup,
  path: string,
  payload: Record<string, unknown>,
) {
  const host =
    env.PLAID_ENV === "production"
      ? "https://production.plaid.com"
      : "https://sandbox.plaid.com";
  const r = await fetch(host + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "PLAID-CLIENT-ID": env.PLAID_CLIENT_ID!,
      "PLAID-SECRET": env.PLAID_SECRET!,
    },
    body: JSON.stringify(payload),
    redirect: "manual",
    signal: AbortSignal.timeout(12500),
  });
  const d = (await r.json()) as PlaidResponse;
  if (d.error_code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION")
    throw new Mutation();
  if (!r.ok || d.error_code)
    throw new ProviderError(
      d.error_code === "ITEM_LOGIN_REQUIRED"
        ? "The bank needs renewed consent. Disconnect and reconnect."
        : "Plaid could not complete this step. Your published entries were not replaced.",
    );
  return d;
}
function normalize(v: PlaidEntry): Entry {
  if (v.iso_currency_code !== "CAD")
    throw new ProviderError(
      "Only CAD transactions are supported. Choose CAD accounts.",
    );
  if (
    typeof v.amount !== "number" ||
    !Number.isFinite(v.amount) ||
    Math.abs(v.amount * 100 - Math.round(v.amount * 100)) > 0.00001
  )
    throw new ProviderError("Review the institution’s transaction precision.");
  const group = String(v.personal_finance_category?.primary ?? "").replaceAll(
    "_",
    " ",
  );
  return entry.parse({
    account: v.account_id,
    id: v.transaction_id,
    day: v.date,
    amount: (-v.amount).toFixed(2),
    memo: String(v.merchant_name || v.name || "Bank transaction").slice(0, 100),
    category: group.startsWith("TRANSFER") ? "" : group,
    pending: v.pending,
    prior: v.pending_transaction_id || undefined,
  });
}
export async function bankService(
  req: Request,
  env: Setup,
  owner: string | null,
) {
  if (!owner) return err("Sign in to use bank sync.", 401);
  const db = env.DB;
  if (!db) return err("Storage unavailable.", 503);
  const m = req.method;
  if (m !== "GET" && m !== "POST") return err("Unsupported method.", 405);
  if (
    m === "POST" &&
    (![
      new URL(req.url).origin,
      "https://myfinance-wealth-studio.aryansaini2626.chatgpt.site",
    ].includes(req.headers.get("origin") ?? "") ||
      req.headers.get("sec-fetch-site") === "cross-site" ||
      !req.headers.get("content-type")?.includes("application/json"))
  )
    return err("Origin mismatch.", 403);
  let configured = "";
  try {
    if (
      ["sandbox", "production"].includes(env.PLAID_ENV ?? "") &&
      env.PLAID_CLIENT_ID &&
      env.PLAID_SECRET &&
      decode(env.BANK_DATA_KEY ?? "").length === 32
    )
      configured = env.PLAID_ENV!;
  } catch {}
  try {
    const row = await db
      .prepare(
        "SELECT version,data FROM records WHERE owner=? AND currency='CAD' AND kind='bank'",
      )
      .bind(owner)
      .first<{ version: number; data: string }>();
    let state: State = row ? JSON.parse(row.data) : { book: blank() };
    let version = row?.version ?? 0;
    const scope = Array.from(
      new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          bytes("MyFinance bank ledger / " + owner),
        ),
      ),
    )
      .map((x) => x.toString(16).padStart(2, "0"))
      .join("");
    const view = (message?: string, url?: string) =>
      safe({
        scope,
        version,
        configured,
        book: state.book,
        auto: !!state.auto,
        follow: state.follow,
        connected: !!state.access,
        linking: !!state.link,
        pages: state.stage?.pages ?? 0,
        updated: state.updated,
        message,
        url,
      } satisfies BankView);
    if (m === "GET") return view();
    if (Number(req.headers.get("content-length")) > 1450000)
      return err("Split your file into smaller batches.", 413);
    const raw = await req.text();
    if (raw.length > 1450000) return err("Use a smaller import.", 413);
    const body = input.parse(JSON.parse(raw));
    if (
      (body.scope !== undefined && body.scope !== scope) ||
      body.version !== version
    )
      return err("Bank data changed. Reload before continuing.", 409);
    const save = async (next: State) => {
      const json = JSON.stringify(next);
      if (bytes(json).length > 1700000)
        throw new ProviderError(
          "The workspace limit was reached. Export your statement before starting a smaller history.",
        );
      const result = version
        ? await db
            .prepare(
              "UPDATE records SET data=?,version=version+1,created=? WHERE owner=? AND currency='CAD' AND kind='bank' AND version=?",
            )
            .bind(json, new Date().toISOString(), owner, version)
            .run()
        : await db
            .prepare(
              "INSERT OR IGNORE INTO records(owner,currency,kind,version,data,created) VALUES (?,'CAD','bank',1,?,?)",
            )
            .bind(owner, json, new Date().toISOString())
            .run();
      if (!result.meta.changes) throw new Error("stale");
      state = next;
      version++;
    };
    const { op } = body;
    if (op === "follow" && body.follow) {
      if (!state.book.rows.length) return err("Import transactions first.");
      await save({
        ...state,
        follow: body.follow,
        book: log(state.book, "Plan linked to posted cash flow"),
      });
      return view("Plan linked. Your saved versions remain unchanged.");
    }
    if (op === "pause") {
      await save({
        ...state,
        follow: undefined,
        book: log(state.book, "Automatic plan updates stopped"),
      });
      return view("Automatic plan updates stopped.");
    }
    if (op === "auto" && state.access && typeof body.auto === "boolean") {
      await save({
        ...state,
        auto: body.auto,
        book: log(
          state.book,
          body.auto ? "Automatic sync enabled" : "Automatic sync paused",
        ),
      });
      return view(
        body.auto
          ? "Checking every 15 minutes while MyFinance is open."
          : "Automatic bank checks paused.",
      );
    }
    if (op === "check" && body.check) {
      let next: Book;
      try {
        next = checkPeriod(state.book, body.check);
      } catch {
        return err(
          "Check that posted transactions match your closing balance.",
        );
      }
      await save({ ...state, book: next });
      return view("Statement saved. Any future variance will be flagged.");
    }
    if (op === "import") {
      if (state.access || state.link || !body.items)
        return err(
          "Use one source per ledger. Finish or disconnect bank sync first.",
        );
      let r;
      try {
        r = reconcile(state.book, { items: body.items, removed: [] });
      } catch {
        return err(
          "Resolve duplicate IDs, conflicting pending references or the ledger size before importing.",
        );
      }
      if (r.changed)
        await save({
          ...state,
          book: r.book,
          updated: new Date().toISOString(),
        });
      return view(r.summary + " · " + r.stats.unchanged + " unchanged");
    }
    if (
      op === "pair" ||
      op === "unpair" ||
      op === "category" ||
      op === "exclude" ||
      op === "include"
    ) {
      let updated;
      try {
        updated = adjust(state.book, body.id ?? "", op, body.value ?? "");
      } catch {
        return err("Check this transaction and its matching account.");
      }
      await save({ ...state, book: updated });
      return view("Review saved.");
    }
    if (op === "clear") {
      if (state.access || state.link)
        return err("Disconnect your provider before clearing the ledger.");
      await save({ book: blank() });
      return view("Imported ledger cleared.");
    }
    if (op === "cancel" && !state.access) {
      await save({ ...state, link: undefined, mode: undefined });
      return view("Link cancelled.");
    }
    if (!configured || (state.mode && state.mode !== configured))
      return err("Provider setup is unavailable for this workspace.", 503);
    if (op === "start") {
      if (state.access || state.link || state.book.rows.length)
        return err("Start with an empty bank ledger.");
      const data = await plaid(env, "/link/token/create", {
        user: { client_user_id: owner },
        client_name: "MyFinance",
        products: ["transactions"],
        country_codes: ["CA"],
        language: "en",
        hosted_link: {},
        transactions: { days_requested: 90 },
      });
      const location = new URL(data.hosted_link_url ?? "");
      if (location.origin !== "https://secure.plaid.com" || !data.link_token)
        return err("Unexpected provider response.", 502);
      await save({
        ...state,
        mode: configured,
        link: await protect(data.link_token, env, owner, true),
      });
      return view(
        "Complete consent on Plaid. Then return and choose Finish connection.",
        location.href,
      );
    }
    if (op === "finish" && state.link && !state.access) {
      const details = await plaid(env, "/link/token/get", {
        link_token: await protect(state.link, env, owner, false),
      });
      const token = details.link_sessions
        ?.flatMap((s) => s.results?.item_add_results ?? [])
        .find((i) => i.public_token)?.public_token;
      if (!token)
        return err(
          "No completed connection yet. Finish in Plaid or cancel setup.",
        );
      const exchanged = await plaid(env, "/item/public_token/exchange", {
        public_token: token,
      });
      if (!exchanged.access_token)
        throw new ProviderError("Bank did not supply an access token.");
      await save({
        ...state,
        link: undefined,
        access: await protect(exchanged.access_token, env, owner, true),
      });
      return view("Connected. Choose Sync bank to fetch transactions.");
    }
    if (!state.access) return err("Connect a bank first.");
    const token = await protect(state.access, env, owner, false);
    if (op === "unlink") {
      await plaid(env, "/item/remove", { access_token: token });
      await save({
        book: log(state.book, "Institution disconnected"),
        updated: state.updated,
      });
      return view("Connection revoked. Saved entries remain until cleared.");
    }
    if (op !== "sync") return err("Invalid operation.");
    if (body.auto) {
      if (!state.auto) return err("Automatic checks are off.", 409);
      if (
        !state.stage &&
        state.updated &&
        Date.now() - Date.parse(state.updated) < 15 * 60 * 1000
      )
        return view("Already up to date.");
    }
    let resets = 0;
    for (let i = 0; i < 4; i++) {
      const stage = state.stage ?? {
        items: [],
        removed: [],
        next: state.cursor ?? "",
        pages: 0,
      };
      let d;
      try {
        d = await plaid(env, "/transactions/sync", {
          access_token: token,
          count: 250,
          ...(stage.next ? { cursor: stage.next } : {}),
        });
      } catch (e) {
        if (!(e instanceof Mutation)) throw e;
        await save({ ...state, stage: undefined });
        if (++resets > 1)
          return err(
            "Source changed again. Sync later from the last committed cursor.",
            409,
          );
        continue;
      }
      if (
        !Array.isArray(d.added) ||
        !Array.isArray(d.modified) ||
        !Array.isArray(d.removed) ||
        typeof d.next_cursor !== "string" ||
        typeof d.has_more !== "boolean" ||
        (d.has_more && d.next_cursor === stage.next)
      )
        return err("Incomplete provider response. Retry sync.", 502);
      const items = new Map(stage.items.map((x) => [x.id, x])),
        removed = new Set<string>(stage.removed);
      for (const v of d.removed) {
        removed.add(v.transaction_id);
        items.delete(v.transaction_id);
      }
      for (const v of [...d.added, ...d.modified]) {
        const x = normalize(v);
        items.set(x.id, x);
        removed.delete(x.id);
      }
      const batch = {
        items: [...items.values()],
        removed: [...removed],
        next: d.next_cursor,
        pages: stage.pages + 1,
      };
      if (d.has_more) {
        await save({ ...state, stage: batch });
        continue;
      }
      const result = reconcile(state.book, batch);
      await save({
        ...state,
        book: result.book,
        cursor: d.next_cursor,
        stage: undefined,
        updated: new Date().toISOString(),
      });
      return view(
        d.next_cursor
          ? result.summary
          : "Waiting for bank history. Sync again later.",
      );
    }
    return view(
      "Progress saved. Continue sync to publish the remaining pages.",
    );
  } catch (e) {
    if (e instanceof ProviderError) return err(e.message, 502);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return err("Review the transaction format and required fields.");
    if (e instanceof Error && e.message === "stale")
      return err("Another update won. Reload before continuing.", 409);
    return err(
      "Bank update paused. Reload and retry from the saved checkpoint.",
      503,
    );
  }
}
