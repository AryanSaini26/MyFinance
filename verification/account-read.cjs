// Mock only the transport. Mount the private suite so a sample fallback cannot silently enable Save.
const { buildSync } = require("esbuild");
const assert = require("node:assert/strict");
const path = require("node:path");
const root = path.resolve("hosted");
const { outputFiles } = buildSync({
  bundle: true,
  platform: "browser",
  write: false,
  minify: true,
  jsx: "automatic",
  tsconfig: "hosted/tsconfig.json",
  alias: { "@": root },
  define: { "process.env.NODE_ENV": '"production"' },
  external: ["/web-geist.woff2"],
  outfile: "ui.js",
  stdin: {
    resolveDir: root,
    loader: "tsx",
    contents: `
  import "./app/globals.css";
  import {createRoot} from "react-dom/client";
  import Suite from "./finance/suite";
  createRoot(document.getElementById("app")).render(<Suite currency="CAD" start="2027-01"/>);
`,
  },
});
module.exports = async function verify(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 } });
  page.setDefaultTimeout(9000);
  let failed = "goals",
    writes = 0;
  try {
    await page.route("**/*", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (request.method() !== "GET") {
        writes++;
        return route.fulfill({
          status: 409,
          json: { error: { message: "Revision conflict" } },
        });
      }
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css"><div id="app"></div><script src="/ui.js"></script></html>',
        });
      const file = outputFiles.find((f) => f.path.endsWith(url.pathname));
      if (file)
        return route.fulfill({
          contentType: url.pathname.endsWith(".js")
            ? "application/javascript"
            : "text/css",
          body: file.text,
        });
      if (url.pathname === "/api/" + failed)
        return route.fulfill({
          status: 503,
          json: { error: { message: "Unavailable" } },
        });
      if (url.pathname.startsWith("/api/goals"))
        return route.fulfill({ json: [] });
      return route.abort();
    });
    await page.goto("https://studio.test/#plan");
    const save = page.getByRole("button", { name: "Save plan", exact: true });
    const warning = page.locator(".account-notice");
    await warning.getByText(/Example goals/).waitFor();
    assert.ok(await save.isDisabled());
    failed = "goals/versions";
    page.once("dialog", (d) => d.accept());
    await warning.getByRole("button", { name: "Retry" }).click();
    await warning.getByText(/History unavailable/).waitFor();
    assert.ok(await save.isDisabled());
    failed = "";
    await warning.getByRole("button", { name: "Retry" }).click();
    await warning.waitFor({ state: "hidden" });
    await page.locator(".mx-toolbar button.mx-go:enabled").waitFor();
    assert.equal(writes, 0);
    await page.getByLabel("Scenario name").fill("Keep my draft");
    await save.click();
    const review = page.getByRole("button", { name: "Review versions" });
    await review.waitFor();
    assert.ok(await save.isDisabled());
    assert.equal(
      await page.getByLabel("Scenario name").inputValue(),
      "Keep my draft",
    );
    await review.click();
    await page.locator(".mx-toolbar button.mx-go:enabled").waitFor();
    assert.equal(
      await page.getByLabel("Scenario name").inputValue(),
      "Keep my draft",
    );
    assert.equal(writes, 1);
    console.log("Account outage, retry and save gating passed at", width);
  } finally {
    await page.close();
  }
};
