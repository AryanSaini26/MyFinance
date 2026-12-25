import { classic } from "./classic.js";
import { accountAction } from "./account.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 4500 },
);
const client =
  "fixture-only.apps.googleusercontent.com";
const domain = "https://aryansaini.dev";
const cookie = (name, val, seconds) =>
  "__Host-mf-" +
  name +
  "=" +
  val +
  "; Path=/; Max-Age=" +
  seconds +
  "; Secure; HttpOnly; SameSite=Lax";
const read = (request, key) =>
  (request.headers.get("cookie") || "")
    .split(/;\s*/)
    .find((x) => x.startsWith("__Host-mf-" + key + "="))
    ?.split("=")[1] || "";
const hash = async (input) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
const nonce = () => crypto.randomUUID() + crypto.randomUUID();
async function readBody(r, limit) {
  if (!r.headers.get("content-type")?.startsWith("application/json"))
    return null;
  const buf = r.body?.getReader();
  if (!buf) return null;
  let s = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await buf.read();
    if (done) break;
    if (value.byteLength + s.length > limit) {
      await buf.cancel();
      return null;
    }
    s += decoder.decode(value);
  }
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
export async function authenticate(credential, challenge, keys = googleKeys) {
  const { payload: p } = await jwtVerify(credential, keys, {
    algorithms: ["RS256"],
    audience: client,
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    requiredClaims: ["exp", "iat", "sub", "nonce"],
    maxTokenAge: 600,
    clockTolerance: 10,
  });
  if (
    typeof p.sub !== "string" ||
    !p.sub ||
    p.sub.length > 255 ||
    p.nonce !== challenge ||
    p.aud !== client ||
    (p.azp && p.azp !== client)
  )
    throw Error("Identity mismatch");
  return "practice:" + (await hash("google:" + p.sub));
}
export async function practice(r, env, path, keys = googleKeys) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
    "X-Content-Type-Options": "nosniff",
  });
  const reply = (status, v = {}) => Response.json(v, { status, headers });
  const post = r.method === "POST",
    get = r.method === "GET";
  if (
    new URL(r.url).origin !== domain ||
    (!get &&
      (r.headers.get("Origin") !== domain ||
        r.headers.get("X-Practice") !== "1"))
  )
    return reply(403);
  const db = (q, ...args) => env.DB.prepare(q).bind(...args);
  const now = Math.floor(Date.now() / 1000);
  try {
    if (post && path === "challenge") {
      const n = nonce();
      headers.append("Set-Cookie", cookie("challenge", n, 600));
      return reply(200, { nonce: n, client });
    }
    if (post && path === "google") {
      const n = read(r, "challenge");
      if (!/^[0-9a-f-]{72}$/.test(n)) return reply(401);
      const b = await readBody(r, 8192);
      if (typeof b?.credential !== "string") return reply(400);
      let owner;
      try {
        owner = await authenticate(b.credential, n, keys);
      } catch {
        return reply(401);
      }
      const sid = nonce();
      await db("DELETE FROM practice_sessions WHERE expires<=?", now).run();
      const result = await db(
        "INSERT INTO practice_sessions (id,challenge,owner,expires) VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING expires",
        await hash(sid),
        await hash(n),
        owner,
        now + 86400,
      ).first();
      if (!result) return reply(409);
      headers.append("Set-Cookie", cookie("challenge", "", 0));
      headers.append("Set-Cookie", cookie("session", sid, 86400));
      return reply(200, { signedIn: true });
    }
    const raw = read(r, "session");
    const checkSession=get && path==="session";
    if (!/^[a-f0-9-]{72}$/.test(raw)) return checkSession ? reply(200,{signedIn:false}) : reply(401);
    const id = await hash(raw);
    if (post && path === "logout") {
      await db("UPDATE practice_sessions SET owner=NULL WHERE id=?", id).run();
      headers.append("Set-Cookie", cookie("session", "", 0));
      return reply(200);
    }
    if (!checkSession && path !== "replay" && path !== "account" && !/^classic[01]$/.test(path))
      return reply(404);
    const session = await db(
      "SELECT owner FROM practice_sessions WHERE id=? AND expires>?",
      id,
      now,
    ).first();
    if (checkSession) return reply(200,{signedIn:Boolean(session?.owner)});
    if (!session?.owner) return reply(401);
    const owner = session.owner;
    if (path.startsWith("classic"))
      return await classic({ r, owner, db, reply, readBody, path });
    if (path === "account")
      return await accountAction({ r, owner, db, reply, readBody });
    if (get) {
      const row = await db(
        "SELECT state,revision FROM experiments WHERE owner=? AND project='practice-v1'",
        owner,
      ).first();
      return reply(200, {
        state: row ? JSON.parse(row.state) : null,
        revision: row?.revision ?? null,
      });
    }
    const prior = r.headers.get("If-Match") || "";
    if (!/^"(new|[a-f0-9-]{36})"$/.test(prior)) return reply(428);
    const token = prior.slice(1, -1);
    if (r.method === "DELETE") {
      const removed = await db(
        "DELETE FROM experiments WHERE owner=? AND project='practice-v1' AND revision=? RETURNING revision",
        owner,
        token,
      ).first();
      return removed ? reply(200, { revision: null }) : reply(412);
    }
    if (r.method !== "PUT") return reply(405);
    const state = await readBody(r, 96);
    if (
      !Array.isArray(state) ||
      state.length !== 3 ||
      !state.every(Number.isInteger)
    )
      return reply(422);
    const [step, mask, fee] = state;
    if (
      step < 0 ||
      step > 6 ||
      mask < 0 ||
      mask >= 2 ** step ||
      fee < 0 ||
      fee > 100
    )
      return reply(422);
    const revision = crypto.randomUUID(),
      s = JSON.stringify(state);
    const saved =
      token === "new"
        ? await db(
            "INSERT INTO experiments(owner,project,state,revision) VALUES (?,'practice-v1',?,?) ON CONFLICT DO NOTHING RETURNING revision",
            owner,
            s,
            revision,
          ).first()
        : await db(
            "UPDATE experiments SET state=?,revision=? WHERE owner=? AND project='practice-v1' AND revision=? RETURNING revision",
            s,
            revision,
            owner,
            token,
          ).first();
    return saved ? reply(200, { revision }) : reply(412);
  } catch {
    return reply(503);
  }
}
