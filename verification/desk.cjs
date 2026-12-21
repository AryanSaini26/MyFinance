const { chromium, firefox, webkit } = require("playwright");
const assert = require("node:assert/strict");
const { buildSync } = require("../hosted/node_modules/esbuild");
const root = require("node:path").resolve(__dirname, "../hosted");
const { outputFiles } = buildSync({
  absWorkingDir: root,
  bundle: true,
  minify: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    contents:
      'import {createRoot} from "react-dom/client";import Desk from "./finance/practice";createRoot(document.querySelector("#desk")).render(<Desk/>);',
    loader: "tsx",
    resolveDir: root,
  },
});
async function run(engine) {
  const browser = await engine.launch();
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.setContent(
        '<!doctype html><html lang="en"><title>Practice</title><main class="mx" id="desk"></main></html>',
      );
      await page.addStyleTag({ path: root + "/finance/suite.css" });
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.addScriptTag({path:require.resolve("axe-core/axe.min.js")});
      const button = (name) => page.getByRole("button", { name, exact: true });
      await button("Try gap drill").click();
      await button("Buy next open").press("Enter");
      await page.getByText(/Protect position ·/).click();
      await button("Arm exits & advance").click();
      await button("Next bar").click();
      await page.getByText(/The opening gap crossed/).waitFor();
      const slider = page.getByRole("slider");
      await slider.press("Home");
      assert.equal(await slider.getAttribute("aria-valuenow"), "1");
      await slider.press("End");
      assert.equal(await slider.getAttribute("aria-valuenow"), "5");
      page.once("dialog", (d) => d.accept());
      await button("Restart replay").click();
      await page.getByText(/Market conditions ·/).click();
      await page.getByLabel("Fill limit per bar").fill("4");
      await button("Buy next open").click();
      await page
        .getByText(/Partial fill ·/)
        .first()
        .waitFor();
      assert.deepEqual(errors, []);
      const metrics = await page.evaluate(async () => {
        const result = await window.axe.run(document.querySelector("#desk"),{runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21a","wcag21aa"]}});
        return {failures:result.violations.map(v=>[v.id,v.impact,v.nodes.map(n=>n.target).slice(0,2)]),incomplete:result.incomplete.map(v=>[v.id,v.nodes.length,v.nodes.slice(0,4).map(n=>[n.target,n.failureSummary])]),passes:result.passes.length,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      console.log("AXE",engine.name(),width,JSON.stringify(metrics));
      assert.equal(metrics.overflow,0);
      assert.equal(metrics.failures.length,0);
      console.log(
        engine.name(),
        width,
        "gap, keyboard chart, reset and partial fill passed",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const engine of [chromium, firefox, webkit]) await run(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
