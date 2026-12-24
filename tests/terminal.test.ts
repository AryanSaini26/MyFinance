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
    "lens.mjs",
    "story.css",
    "story.mjs",
    "strategy.mjs",
  ]) {
    const read = (root: string) =>
      readFileSync(root + "/public/terminal/" + file, "utf8");
    expect(read("apps/web")).toBe(read("hosted"));
  }
});

it("ships the font, license and brand mark used by the terminal in both builds", () => {
  for (const file of ["web-geist.woff2", "geist-license.txt", "favicon.svg"]) {
    const hosted = readFileSync("hosted/public/" + file);
    expect(hosted.length).toBeGreaterThan(0);
    expect(readFileSync("apps/web/public/" + file).equals(hosted)).toBe(true);
  }
});
