import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("ships identical terminal modules in both web builds", () => {
  for (const file of [
    "desk.css",
    "index.html",
    "desk.mjs",
    "engine.mjs",
    "feed.mjs",
    "investor.mjs",
    "returns.mjs",
    "holdings.mjs",
    "history.mjs",
    "markets.mjs",
    "session.mjs",
    "depth.mjs",
  ]) {
    const read = (root: string) =>
      readFileSync(root + "/public/terminal/" + file, "utf8");
    expect(read("apps/web")).toBe(read("hosted"));
  }
});
