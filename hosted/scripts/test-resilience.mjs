import { buildSync } from "esbuild";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
buildSync({
  entryPoints: ["lib/client-api.ts"],
  bundle: true,
  platform: "node",
  outfile: "work/request.cjs",
});
const { api, RequestError } = createRequire(import.meta.url)(
  "../work/request.cjs",
);
const original = globalThis.fetch,
  timeout = AbortSignal.timeout;
try {
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, "/api/plan");
    assert.equal(opts.cache, "no-store");
    return Response.json({ version: 3 });
  };
  assert.deepEqual(await api("plan"), { version: 3 });
  globalThis.fetch = async () =>
    Response.json({ error: { message: "Please reload." } }, { status: 409 });
  await assert.rejects(api("plan"), { status: 409, message: "Please reload." });
  globalThis.fetch = async () =>
    new Response("<html>Unavailable</html>", { status: 503 });
  await assert.rejects(
    api("plan"),
    (err) =>
      err instanceof RequestError &&
      err.status === 503 &&
      /Try again/.test(err.message),
  );
  let writes = 0;
  globalThis.fetch = async () => {
    writes++;
    throw new TypeError("offline");
  };
  await assert.rejects(api("plan", "PUT", {}), /Check the latest saved data/);
  assert.equal(writes, 1);
  globalThis.fetch = async (_, opts) => opts.signal.throwIfAborted();
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(api("plan", "GET", undefined, ac.signal), {
    name: "AbortError",
  });
  const deadlines = [];
  AbortSignal.timeout = (ms) => {
    deadlines.push(ms);
    return AbortSignal.abort(new DOMException("deadline", "TimeoutError"));
  };
  await assert.rejects(
    api("plan", "GET", undefined, new AbortController().signal),
    { status: 408 },
  );
  await assert.rejects(api("plan", "POST", {}), /timed out.*before retrying/);
  assert.deepEqual(deadlines, [18000, 45000]);
  console.log(
    "Request checks passed: success, conflict, malformed body, offline write, cancellation, read and write deadlines",
  );
} finally {
  globalThis.fetch = original;
  AbortSignal.timeout = timeout;
}
