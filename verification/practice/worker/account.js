import { due } from "./watch.js";
import { apply, duplicate, blank } from "../public/myfinance/ledger.mjs";
import { book } from "./market.js";
export async function accountAction({ r, owner, db, reply, readBody }) {
  const prior = await db(
    "SELECT revision,state FROM practice_accounts WHERE owner=?",
    owner,
  ).first();
  const revision = prior?.revision ?? "new",
    state = prior ? JSON.parse(prior.state) : blank();
  if (r.method === "GET") return reply(200, { revision, state });
  if (r.method !== "POST") return reply(405);
  // A full normalized month can contain 360 compact [date,kind,cents] tuples.
  const a = await readBody(r, 16384);
  if (!a || typeof a.type !== "string") return reply(422);
  if (a.type !== "restoreMonth" && JSON.stringify(a).length > 1024)
    return reply(422);
  if (!r.headers.get("If-Match")) return reply(428);
  if (duplicate(state, a)) return reply(200, { revision, state });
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
  return saved
    ? reply(200, {
        revision: v,
        state: next,
        ...(a.type === "check" ? { observation: q } : {}),
      })
    : reply(412);
}
