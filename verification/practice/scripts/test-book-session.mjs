import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { connectBooks } from "../public/terminal/sync.mjs";

const previous = new Map(["document", "fetch", "BroadcastChannel"].map((key) => [key, globalThis[key]]));
const elements = new Map();
const byId = (name) => {
  if (!elements.has(name)) elements.set(name, { selectedIndex: 0 });
  return elements.get(name);
};
const dialog = {
  setAttribute() {},
  insertAdjacentHTML() {},
  showModal() { this.open = true; },
  close() { this.open = false; this.onclose(); },
};
try {
  globalThis.document = {
    getElementById: byId,
    createElement: () => dialog,
    body: { append() {} },
  };
  globalThis.BroadcastChannel = undefined;
  connectBooks({ pause() {}, load() {}, snapshot() { return {}; } });
  for (const signedIn of [false, true]) {
    const paths = [];
    globalThis.fetch = async (url, opts) => {
      paths.push(url);
      assert.equal(opts.cache, "no-store");
      return Response.json(url.endsWith("/session") ? { signedIn } : { version: "new" });
    };
    byId("book-account").onclick();
    await settle();
    assert.deepEqual(paths, signedIn
      ? ["/api/practice/session", "/api/practice/classic0"]
      : ["/api/practice/session"]);
    assert.equal(byId("pushBook").disabled, !signedIn);
    assert.match(byId("cloud-info").textContent, signedIn ? /Practice A/ : /Sign in/);
    dialog.close();
  }
  console.log("Account opens check the session before requesting a private practice book.");
} finally {
  for (const [key, value] of previous) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
}
