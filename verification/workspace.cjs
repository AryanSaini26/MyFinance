const assert = require("node:assert/strict");
const path = require("node:path");
const root = process.env.MF_UI_ROOT || path.resolve(__dirname, "../hosted");
const { buildSync } = require(path.join(root, "node_modules/esbuild"));

// Exercise the same suite as the hosted app, with in-browser storage and no account.
const { outputFiles } = buildSync({
  absWorkingDir: root,
  bundle: true,
  external: ["/web-geist.woff2"],
  write: false,
  minify: true,
  jsx: "automatic",
  alias: { "@": root },
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    contents: `
 import "./app/globals.css";
 import {createRoot} from "react-dom/client";
 import Suite from "./finance/suite";
 createRoot(document.getElementById("app")).render(<Suite currency="CAD" start="2027-01" offline={[{id:"0",name:"Travel",target:"4800",saved:"1200",due_month:"2027-08"}]}/>);
 `,
    loader: "tsx",
    resolveDir: root,
  },
  outfile: "ui.js",
});
const js = outputFiles.find((f) => f.path.endsWith(".js")).text;
const css = outputFiles.find((f) => f.path.endsWith(".css")).text;
module.exports = async function checkWorkspace(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const errors = [];
  page.setDefaultTimeout(9000);
  page.on("pageerror", (err) => errors.push(err.message));
  try {
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (url === "https://studio.test/web-geist.woff2")
        return route.fulfill({
          contentType: "font/woff2",
          path: path.join(root, "public/web-geist.woff2"),
        });
      if (url === "https://studio.test/")
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html lang="en"><meta charset="utf-8"><title>Plan</title><style>' +
            css +
            '</style><div id="app"></div><script src="/app.js"></script></html>',
        });
      if (url === "https://studio.test/app.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: js,
        });
      return route.fulfill({ status: 404, body: "Offline" });
    });
    const mobile = width < 941;
    const nav = page.getByRole("navigation", {
      name: mobile ? "Mobile navigation" : "Main navigation",
    });
    const button = (name, scope = page) =>
      scope.getByRole("button", { name, exact: true });
    const text = (name) => page.getByText(name, { exact: true });
    const fits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "Horizontal overflow at " + page.url(),
      );
    await page.goto("https://studio.test/");
    await text("Posted spending").first().waitFor();
    await fits();
    await button("Plan", nav).click();
    await text("Plan inputs").waitFor();
    const spending = page.getByLabel("Spending / month", { exact: true });
    // Focus switches the currency display to an editable ungrouped decimal.
    // Select after that change so an earlier selection cannot be lost.
    await spending.click();
    assert.equal(await spending.inputValue(), "3500");
    await spending.selectText();
    await spending.press("Backspace");
    assert.equal(await spending.inputValue(), "");
    await page
      .locator('input[aria-label="Spending / month"][aria-invalid="true"]')
      .waitFor();
    assert.ok(await button("Save plan").isDisabled());
    await spending.fill("3600");
    await text("Monthly savings").waitFor();
    await fits();
    const planning = page.getByRole("navigation", { name: "Planning" });
    await button("Goals", planning).click();
    await page.locator("summary").filter({ hasText: "Travel" }).click();
    await page.getByLabel("Already saved", { exact: true }).fill("1800");
    await text("Apply or discard goal edits before saving.").waitFor();
    assert.ok(await button("Save plan").isDisabled());
    await button("Apply goals").click();
    await text("Goals applied. Save the plan to keep them.").waitFor();
    await button("Save plan").click();
    await page.getByText(/Saved v1 · Plan/).waitFor();
    await fits();
    await page.goBack();
    await text("Plan inputs").waitFor();
    assert.equal(await spending.inputValue(), "3,600");
    await button(mobile ? "More" : "All tools", nav).click();
    const sheet = page.getByRole("dialog", { name: "All tools" });
    await button("Break-even", sheet).click();
    await button("Set spending").click();
    await text("On target").first().waitFor();
    await fits();
    await button("Job offers", planning).click();
    await button("Job offers", planning)
      .and(page.locator('[aria-current="page"]'))
      .waitFor();
    await fits();
    await button("Stress test", planning).click();
    await fits();
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 740 });
      await button("Goals", planning).click();
      await text("Your goals").waitFor();
      await fits();
    }
    assert.deepEqual(errors, []);
    console.log(
      browser.browserType().name(),
      width,
      "workspace navigation, goal edits, save, back and break-even passed",
    );
  } catch (e) {
    console.error({
      width,
      url: page.url(),
      errors,
      state: await page
        .locator("body")
        .innerText()
        .then((s) => s.slice(0, 650))
        .catch(() => null),
    });
    throw e;
  } finally {
    await page.close();
  }
};
