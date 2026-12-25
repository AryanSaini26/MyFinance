import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (root, path) => readFileSync(new URL(root + path, import.meta.url), "utf8");
const web = "../../../apps/web/public/terminal/";
const hosted = "../../../hosted/public/terminal/";
const practice = "../public/terminal/";
const files = (root) => readdirSync(new URL(root, import.meta.url)).sort();

// Practice has a separate origin, sign-in and live data providers. Keep the
// engine identical and make every new adapter difference an explicit decision.
const adapters = new Set(["index.html", "desk.css", "desk.mjs", "investor.mjs", "markets.mjs"]);
assert.deepEqual(files(web), files(hosted));
assert.deepEqual(files(practice), [
  ...files(web).filter((name) => name !== "feed.mjs"), "sync.mjs", "ticks.mjs", "mark.svg",
].sort());
for (const name of files(web)) {
  const source = read(web, name);
  assert.ok(read(hosted, name) === source, `Hosted terminal drift in ${name}`);
  if (!adapters.has(name) && name !== "feed.mjs")
    assert.ok(read(practice, name) === source, `Practice terminal drift in ${name}`);
}
for (const root of [web, practice]) {
  const html = read(root, "index.html");
  for (const id of ["watch", "book", "timeline", "account-toggle", "strategy-view"]) {
    assert.equal(html.split(`id="${id}"`).length, 2, `${root} requires exactly one ${id}`);
  }
  assert.match(read(root, "desk.css"), /scroll-snap-type:\s*x mandatory/);
}
