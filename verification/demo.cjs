const accountRead = require("./account-read.cjs");
// Render the actual component with synthetic data in a fresh browser context.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const js = require("esbuild").buildSync({
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  tsconfig: "hosted/tsconfig.json",
  alias: { "@": path.resolve("hosted") },
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    resolveDir: path.resolve("hosted"),
    loader: "tsx",
    contents:
      'import {createRoot} from "react-dom/client";import Demo from "./finance/demo";createRoot(document.getElementById("app")).render(<Demo/>);',
  },
}).outputFiles[0].text;
const css = ["globals.css", "demo/demo.css"]
  .map((x) => fs.readFileSync("hosted/app/" + x, "utf8"))
  .join("\n");
if (process.argv.includes("--compile")) process.exit(0);
(async () => {
  const browser = await require("@playwright/test").chromium.launch();
  try {
    for (const width of [1366, 390]) {
      await accountRead(browser, width);
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(9000);
      const problems = [];
      page.on("pageerror", (e) => problems.push(e.message));
      const root = "https://example.test/";
      await page.route("**/*", (route) => {
        const u = route.request().url();
        if (
          new URL(u).pathname === "/" &&
          new URL(u).origin === new URL(root).origin
        )
          return route.fulfill({
            contentType: "text/html",
            body:
              '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
              css +
              '</style><body><div id="app"></div><script src="/test.js"></script></body></html>',
          });
        if (u === root + "test.js")
          return route.fulfill({ contentType: "text/javascript", body: js });
        if (u === root + "web-geist.woff2" || u === root + "favicon.svg") {
          const filename = u.slice(root.length);
          return route.fulfill({
            path: path.resolve("hosted/public", filename),
            contentType: filename.endsWith(".svg")
              ? "image/svg+xml"
              : "font/woff2",
          });
        }
        problems.push(route.request().resourceType());
        return route.abort();
      });
      const see = (text) =>
        page.getByText(text, { exact: true }).first().waitFor();
      const tap = (name) =>
        page.getByRole("button", { name, exact: true }).click();
      const fits = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          "Horizontal overflow " + width,
        );
      await page.goto(root);
      await page.locator('main[aria-busy="false"]').waitFor();
      await see("$36,064");
      await see("$2,254.67");
      await fits();
      await tap("March preview");
      await see("Forecast on hold");
      await tap("Next update");
      await see("Card purchase posts");
      await tap("Next update");
      await see("All three accounts balance");
      await tap("Redelivery");
      await see("$36,064");
      const receipt = page.locator(".receipt");
      await receipt.getByText("Verify the repeated delivery").waitFor();
      const comparisons = await receipt.locator("tbody tr").allTextContents();
      assert.equal(comparisons.length, 3);
      for (const row of await receipt.locator("tbody tr").all()) {
        const [, before, after] = await row.locator("td").allTextContents();
        assert.ok(before);
        assert.equal(before, after);
      }
      await tap("Bank activity");
      await page.waitForURL(
        (url) =>
          url.searchParams.get("scene") === "bank" &&
          url.searchParams.get("step") === "5",
      );
      await page.reload();
      await see("Match the closing balances");
      await fits();
      await page.getByLabel("Search transactions").fill("Orchard");
      await tap("Plan & stress");
      await page.getByLabel("Two months without pay").check();
      await fits();
      await tap("Portfolio");
      await see("What grew and what you added");
      await fits();
      const file = page.waitForEvent("download");
      await tap("Export scenario");
      const exported = JSON.parse(
        fs.readFileSync(await (await file).path(), "utf8"),
      );
      assert.equal(exported.rows.length, 42);
      assert.equal(exported.assumptions.gap, true);
      assert.equal(exported.portfolio.gain, "800.00");
      await tap("Reset");
      await see("Opening month");
      await tap("Play bank updates");
      await tap("Pause replay");
      assert.deepEqual(
        await page.evaluate(() => [
          localStorage.length,
          sessionStorage.length,
          document.cookie,
        ]),
        [0, 0, ""],
      );
      assert.deepEqual(problems, []);
      await page.close();
      console.log(
        "Isolated household, export and layout passed at width",
        width,
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
