import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { replay, tape } from "../public/myfinance/replay.mjs";
import { practice } from "../worker/practice.js";
const db = new DatabaseSync(":memory:");
for (const file of readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("drizzle/" + file, "utf8"));
const env = {
  DB: {
    prepare: (s) => ({
      bind: (...p) => ({
        first: () => db.prepare(s).get(...p),
        run: () => db.prepare(s).run(...p),
      }),
    }),
  },
};
const { publicKey, privateKey } = await generateKeyPair("RS256");
const origin = "https://aryansaini.dev";
const req = async (
  path,
  status,
  cookie = "",
  data = undefined,
  rev = "new",
  method = data ? "POST" : "GET",
  site = origin,
) => {
  const r = await practice(
    new Request(origin + "/api/practice/" + path, {
      method,
      headers: {
        origin: site,
        "X-Practice": "1",
        cookie,
        "If-Match": '"' + rev + '"',
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    }),
    env,
    path,
    publicKey,
  );
  assert.equal(r.status, status, path);
  assert.match(r.headers.get("cache-control"), /no-store/);
  const cookies = r.headers.getSetCookie();
  for (const c of cookies) assert.match(c, /Secure; HttpOnly; SameSite=Lax/);
  return { ...(await r.json()), cookie: cookies.at(-1)?.split(";")[0] };
};
const login = async (sub) => {
  const c = await req("challenge", 200, "", {});
  const issue = (
    nonce = c.nonce,
    aud = c.client,
    iss = "https://accounts.google.com",
    exp = "5m",
  ) =>
    new SignJWT({ nonce })
      .setProtectedHeader({ alg: "RS256" })
      .setSubject(sub)
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(privateKey);
  for (const args of [
    ["wrong"],
    [undefined, "another-client"],
    [undefined, undefined, "wrong"],
    [undefined, undefined, undefined, 1],
  ])
    await req("google", 401, c.cookie, { credential: await issue(...args) });
  const data = { credential: await issue() };
  const res = await req("google", 200, c.cookie, data);
  await req("google", 409, c.cookie, data);
  return res.cookie;
};
await req("replay", 401);
await req("challenge", 403, "", {}, "new", "POST", "https://example.org");
const a = await login("guest-a"),
  b = await login("guest-b"),
  a2 = await login("guest-a");
const put = (c, s, n, t = "new") => req("replay", n, c, s, t, "PUT");
for (const state of [
  [7, 1, 5],
  [1, 2, 5],
  [2, 1, -1],
  [1, 0, 101],
  [0.2, 0, 0],
  {},
  [],
])
  await put(a, state, 422);
const one = await put(a, [1, 1, 5], 200);
assert.deepEqual((await req("replay", 200, a2)).state, [1, 1, 5]);
assert.equal((await req("replay", 200, b)).state, null);
await put(b, [1, 1, 5], 412, one.revision);
const two = await put(a2, [2, 3, 0], 200, one.revision);
await put(a, [2, 0, 0], 412, one.revision);
await req("replay", 412, b, undefined, two.revision, "DELETE");
await req("replay", 200, a, undefined, two.revision, "DELETE");
await req("logout", 200, a, {});
await req("replay", 401, a);
db.exec("UPDATE practice_sessions SET expires=0");
await req("replay", 401, a2);
let count = 0;
for (let i = 0; i <= 6; i++)
  for (let m = 0; m < 2 ** i; m++)
    for (let fee = 0; fee <= 100; fee += 5) {
      const x = replay([i, m, fee]);
      assert.deepEqual(x, replay([i, m, fee], tape.slice(0, 84 + i * 20)));
      assert.equal(x.history.length, i);
      assert.equal(x.values.length, 1 + i * 20);
      assert.equal(
        x.history.reduce((a, t) => a + t.change, 1e6),
        x.account,
      );
      assert.ok(x.dip <= 0 && x.dip >= -1);
      if (!m) assert.equal(x.account, 1e6);
      if (m === 2 ** i - 1) assert.equal(x.account, x.hold);
      count++;
    }
console.log(
  "Passed " +
    count +
    " replay states, verified ID claims, one-use login, account boundaries, conflict handling, expiry, logout and deletion",
);
