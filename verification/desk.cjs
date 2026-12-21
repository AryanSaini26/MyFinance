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
      const contrast = await page.getByLabel("Trade thesis").evaluate((field) => {
        const label = getComputedStyle(field, "::placeholder");
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const luminance = () =>
          [...ctx.getImageData(0, 0, 1, 1).data]
            .slice(0, 3)
            .reduce((sum, channel, i) => {
              const v = channel / 255;
              const linear = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
              return sum + linear * [0.2126, 0.7152, 0.0722][i];
            }, 0);
        ctx.fillStyle = getComputedStyle(field).backgroundColor;
        ctx.fillRect(0, 0, 1, 1);
        const bg = luminance();
        ctx.fillStyle = label.color;
        ctx.globalAlpha = Number(label.opacity);
        ctx.fillRect(0, 0, 1, 1);
        const fg = luminance();
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
      console.log(engine.name(), width, "trade thesis contrast", contrast);
      assert.ok(contrast >= 4.5);
      assert.deepEqual(errors, []);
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
