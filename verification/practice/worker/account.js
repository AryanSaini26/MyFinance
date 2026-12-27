import { due } from "./watch.js";
import {
  apply,
  retryStatus,
  orderConflict,
  blank,
} from "../public/myfinance/ledger.mjs";
import { book } from "./market.js";
export async function accountAction({ r, owner, db, reply, readBody }) {
  const readAccount = () =>
    db(
      "SELECT revision,state FROM practice_accounts WHERE owner=?",
      owner,
    ).first();
  const prior = await readAccount();
  const revision = prior?.revision ?? "new",
    state = prior ? JSON.parse(prior.state) : blank();
  if (r.method === "GET") {
    // Keep browser preferences apart without exposing the storage key or sign-in identity.
    const data = new TextEncoder().encode("watch-v1:" + owner);
    const digest = await crypto.subtle.digest("SHA-256", data);
    const watchScope = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,"0")).join("");
    return reply(200, { revision, state, watchScope });
  }
  if (r.method !== "POST") return reply(405);
  // A full normalized month can contain 360 compact [date,kind,cents] tuples.
  const a = await readBody(r, 16384);
  if (!a || typeof a.type !== "string") return reply(422);
  if (a.type !== "restoreMonth" && JSON.stringify(a).length > 1024)
    return reply(422);
  if (!r.headers.get("If-Match")) return reply(428);
  const replay = (state, revision) => {
    const retry = retryStatus(state, a);
    if (retry === "conflict") return reply(409, { error: orderConflict });
    if (retry === "replay") return reply(200, { revision, state });
  };
  const existing = replay(state, revision);
  if (existing) return existing;
  if (r.headers.get("If-Match") !== '"' + revision + '"') return reply(412);
  let q, next;
  if (["trade", "submit", "check"].includes(a.type)) {
    try {
      q = await book(a.symbol, a.source);
    } catch {
      return reply(503, {
        error: "Price verification unavailable. No fill was recorded.",
      });
    }
  }
  try {
    next = apply(state, a, q);
  } catch (e) {
    return reply(422, { error: e.message });
  }
  if (next === state)
    return reply(200, {
      revision,
      unchanged: true,
      ...(a.type === "check" ? { observation: q } : {}),
    });
  const v = crypto.randomUUID(),
    data = JSON.stringify(next);
  if (new TextEncoder().encode(data).byteLength > 1400000)
    return reply(413, {
      error: "Account storage is full. Export a month before removing it.",
    });
  const saved = prior
    ? await db(
        "UPDATE practice_accounts SET revision=?,state=?,next_check=? WHERE owner=? AND revision=? RETURNING revision",
        v,
        data,
        due(next),
        owner,
        revision,
      ).first()
    : await db(
        "INSERT INTO practice_accounts (owner,revision,state,next_check) VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING revision",
        owner,
        v,
        data,
        due(next),
      ).first();
  if (saved)
    return reply(200, {
      revision: v,
      state: next,
      ...(a.type === "check" ? { observation: q } : {}),
    });
  // Two devices can both read the old revision before either writes. Read
  // the winner once. A different ID still requires review of the new state.
  if (a.type === "trade" || a.type === "submit") {
    const latest = await readAccount();
    if (latest)
      return replay(JSON.parse(latest.state), latest.revision) ?? reply(412);
  }
  return reply(412);
}
