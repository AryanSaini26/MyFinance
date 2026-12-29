const checkWorkspace = require("./workspace.cjs");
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
async function checkStream(page) {
  let synced = { version: 0, rows: [] };
  // Serve only the actual static bundle. No account or external network is needed.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname === "terminal.test" &&
      url.pathname === "/api/practice/fractional"
    ) {
      if (route.request().method() === "POST") {
        const { rows, version } = route.request().postDataJSON();
        synced = { rows, version: version + 1 };
      }
      return route.fulfill({ json: synced });
    }
    if (
      [
        "paper-api.alpaca.markets",
        "data.alpaca.markets",
        "api.gold-api.com",
      ].includes(url.hostname)
    ) {
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
      };
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ headers, status: 204 });
      const prices = [
        { t: "2025-01-01", c: 100 },
        { t: "2025-02-01", c: 90 },
        { t: "2025-02-02", c: 110 },
      ];
      let json;
      if (url.hostname === "api.gold-api.com")
        json = {
          symbol: "XAU",
          currency: "USD",
          price: 3000,
          updatedAt: "2025-01-01",
        };
      else if (url.pathname.endsWith("/latest/quotes"))
        json = {
          quotes: {
            "BTC/USD": { t: new Date().toISOString(), ap: 100, bp: 99 },
          },
        };
      else if (url.pathname.includes("/crypto/"))
        json = { bars: { [url.searchParams.get("symbols")]: prices } };
      else if (url.pathname.endsWith("/assets"))
        json = [
          {
            name: "Demo stock",
            status: "active",
            symbol: "DEMO",
            class: "us_equity",
          },
        ];
      else if (url.pathname.endsWith("/news"))
        json = {
          news: [
            {
              id: 1,
              url: "https://example.com/article",
              headline: "Daily article",
              created_at: "2025-01-02",
              symbols: [url.searchParams.get("symbols")],
            },
          ],
        };
      else json = { bars: prices };
      return route.fulfill({ headers, json });
    }
    if (
      url.hostname === "terminal.test" &&
      ["/web-geist.woff2", "/favicon.svg"].includes(url.pathname)
    ) {
      return route.fulfill({
        path: root + "/public" + url.pathname,
        contentType: url.pathname.endsWith(".svg")
          ? "image/svg+xml"
          : "font/woff2",
      });
    }
    if (
      url.hostname !== "terminal.test" ||
      !/^\/(index\.html|(desk|story)\.css|(desk|engine|feed|investor|returns|holdings|markets|history|session|depth|lens|story|strategy|range-measure)\.mjs)$/.test(
        url.pathname,
      )
    )
      return route.abort();
    const type = url.pathname.endsWith(".mjs")
      ? "text/javascript"
      : url.pathname.endsWith(".css")
        ? "text/css"
        : "text/html";
    return route.fulfill({
      path: root + "/public/terminal" + url.pathname,
      contentType: type,
    });
  });
  await page.addInitScript(() => {
    window.WebSocket = class {
      constructor(url) {
        window.fixture = this;
        if (url.includes("kraken.com")) {
          setTimeout(() => this.onopen(), 0);
          return;
        }
        setTimeout(() => this.emit({ T: "success", msg: "connected" }), 0);
      }
      emit(message) {
        this.onmessage({ data: JSON.stringify([message]) });
      }
      send(payload) {
        const { action, method } = JSON.parse(payload);
        if (method === "subscribe") {
          this.onmessage({
            data: '{"channel":"book","type":"snapshot","data":[{"symbol":"BTC/USD","asks":[{"price":100.0,"qty":0.50000000},{"price":101.0,"qty":1.00000000}],"bids":[{"price":99.0,"qty":1.00000000}],"checksum":4048696551}]}',
          });
          return;
        }
        if (action === "auth")
          this.emit({ T: "success", msg: "authenticated" });
        else if (action === "subscribe") {
          this.emit({ T: "subscription" });
          this.tick();
        } else throw Error("Unexpected outbound action");
      }
      tick(offset = 0) {
        this.emit({
          T: "q",
          S: "AAPL",
          t: new Date(Date.now() + offset).toISOString(),
          bp: 99,
          ap: 100,
          bs: 100,
          as: 100,
        });
      }
      close() {
        this.onclose();
      }
    };
  });
  await page.goto("https://terminal.test/index.html");

  await page.click("#strategy-view");
  await page.waitForSelector("#story[open]");
  const range = page.locator("#st-chart");
  await range.press("Shift+ArrowLeft");
  assert.match(await page.innerText("#story .range-measure"), /Drawdown/);
  assert.equal(await range.locator("[data-range]").count(), 1);
  await range.press("Escape");
  assert.equal(await range.locator("[data-range]").count(), 0);
  await page.waitForSelector("#story[open]");
  assert.match(await page.textContent("#st-title"), /Trend returned/);
  assert.equal(await page.locator("#st-comparison tbody tr").count(), 4);
  assert(
    await page
      .locator("#story")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await page.click(".st-scenes button:has-text('Worst decline')");
  assert.match(await page.textContent("#st-caption"), /Low point/);
  await page.locator("#st-time").press("Home");
  assert.equal(await page.inputValue("#st-time"), "0");
  await page.click("#st-play");
  await page.waitForFunction(
    () => Number(document.querySelector("#st-time").value) > 0,
  );
  await page.click("#st-play");
  await page.click('[data-chart="dips"]');
  assert.match(await page.textContent("#st-current"), /%/);
  await page.click('[data-rule="2"]');
  await page.selectOption("#st-cost", "20");
  await page.click('[data-window="late"]');
  assert.match(await page.textContent("#st-title"), /Reversal returned/);
  assert.match(await page.textContent("#st-insight"), /40 bps/);
  await page.click("#st-journal");
  await page.locator("#st-fills tbody tr").first().waitFor();
  await page.emulateMedia({ media: "print" });
  assert(await page.locator("#st-print").isHidden());
  assert(await page.locator("#st-comparison").isVisible());
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  await page.locator("#story").waitFor({ state: "detached" });
  await page.click("#map-view");
  await page.click("#breadth button:has-text('300 quotes')");
  await page.click("#breadth button:has-text('NVDA')");
  assert.match(await page.textContent("#instrument"), /NVDA/);
  assert.match(await page.textContent("#company"), /NVIDIA.*Midpoint/);
  await page.click('[data-bars="30"]');
  assert.equal(
    await page.getAttribute('[data-bars="30"]', "aria-pressed"),
    "true",
  );
  assert.match(await page.textContent("#bar-range"), /Low .*High/);
  assert.match(await page.textContent("#change"), /bars?/);
  await page.click('[data-bars="70"]');
  await page.click("#practice-view");
  assert.equal(
    await page
      .locator("#practice .blind-chart polyline")
      .getAttribute("points")
      .then((x) => x.split(" ").length),
    40,
  );
  await page.click("#practice button:has-text('Hold cash')");
  await page.getByText(/Worst drawdown/).waitFor();
  await page.click("#practice button:has-text('Next round')");
  await page.click("#practice button:has-text('Invest')");
  await page.click("#practice button:has-text('Close')");
  // A quote can arrive between pointerdown and pointerup. Redrawing the
  // whole watchlist here used to lose the AAPL selection and trade NVDA.
  const apple = page.locator("#watch [data-name='AAPL']");
  await apple.evaluate((button) => {
    button.addEventListener("pointerdown", () => {
      document.getElementById("step").click();
    }, { once: true });
  });
  await apple.click();
  assert.match(await page.textContent("#instrument"), /^AAPL /);
  await page.click("#iv-open");
  await page.locator("#iv-risk strong").waitFor();
  await page.locator("#iv-body").waitFor();
  await page.locator("#iv-periods button").first().click();
  assert.match(await page.textContent("#iv-delta"), /22.22%/);
  await page.click("#hold-buy");
  await page.getByText(/Simulated buy/).waitFor();
  assert.match(await page.textContent("#hold-info"), /-\$1\.00/);
  await page.click("#hold-exit");
  await page.getByText(/Simulated sale/).waitFor();
  assert.match(await page.textContent("#hold-info"), /9,999.00/);
  await page.click("#hist summary");
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#hist-push");
  await page.waitForFunction(() =>
    document
      .getElementById("hist-note")
      .textContent.includes("Saved 2 entries"),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#hold-box details:first-of-type summary");
  await page.click("#hold-reset");
  await page.click("#hist-get");
  page.once("dialog", (dialog) => dialog.accept());
  await page.click("#hist-pull");
  await page.waitForFunction(() =>
    document.getElementById("hist-note").textContent.includes("Loaded"),
  );
  assert.match(await page.textContent("#hold-info"), /9,999.00/);
  await page.click("#iv-tape");
  await page.locator("#hold-top").waitFor();
  await page.fill("#hold-size", "100.50");
  assert.match(await page.textContent("#hold-preview"), /2 levels/);
  await page.click("#hold-buy");
  await page.getByText(/avg across 2 levels/).waitFor();
  assert.match(await page.textContent("#hold-info"), /9,898.50/);
  await page.click("#iv-tape");
  await page.selectOption("#iv-compare", "ETH/USD");
  await page.getByText(/common dates/).waitFor();
  await page.getByText("Gold spot", { exact: true }).first().click();
  await page
    .locator("#iv-price")
    .getByText(/3,000.00 . oz/)
    .waitFor();
  await page
    .locator("summary")
    .filter({ hasText: "Use your own history" })
    .click();
  await page.click("#iv-example");
  await page.click("#iv-adjust");
  assert.match(await page.textContent("#iv-gap"), /Adjusted \+2.04%/);
  assert.match(await page.textContent("#iv-unit"), /CAD/);
  // No three-month window or prior December close. All prices still qualify.
  const imported = Array.from(
    { length: 80 },
    (_, i) =>
      new Date(Date.UTC(2025, 2, 1 + i)).toISOString().slice(0, 10) +
      "," +
      (100 + i),
  ).join("\n");
  await page.locator("#iv-csv").setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,close\n" + imported),
  });
  await page.locator("#iv-source").filter({ hasText: "Local CSV" }).waitFor();
  assert.match(await page.textContent("#iv-delta"), /All.*79.00%/);
  await page.getByRole("button", { name: /Compare strategies/ }).click();
  await page.waitForSelector("#story[open]");
  assert.match(await page.textContent("#st-source"), /Local CSV/);
  assert.match(await page.textContent("#st-method"), /80 observations/);
  await page.click("#st-close");
  assert(await page.locator("#iv-body").isVisible());
  await page.click("#iv-close");
  await page.click(".session-menu summary");
  await page.locator(".session-menu summary").press("Escape");
  assert.equal(await page.locator("#drill").isVisible(), false);
  await page.click(".session-menu summary");
  await page.click("#drill");
  assert.equal(await page.locator(".session-menu").getAttribute("open"), null);
  await page.click("#step");
  await page.click('[data-tab="Positions"]');
  const units = page.locator("tbody tr:first-child td:nth-child(2)");
  assert.equal(await units.textContent(), "10");
  await page.reload();
  await page.click("#pause");
  assert.equal(await units.textContent(), "10");
  await page.click("#line");
  assert.equal(await page.getAttribute("#line", "aria-pressed"), "true");
  await page.click("#chart");
  await page.click('[data-stage="buy"]');
  assert.equal(await page.inputValue("#kind"), "limit");
  await page.fill("#price", "1.00");
  await page.selectOption("#tif", "day");
  await page.click("#place");
  await page.click("[data-edit]");
  await page.fill("#newLimit", "2.00");
  await page
    .getByRole("button", { name: "Replace order", exact: true })
    .click();
  assert.match(await page.textContent("#grid"), /replaced/);
  await page.click("[data-cancel]");
  await page.selectOption("#tif", "gtc");
  await page.selectOption("#kind", "market");
  await page.click("#alarm");
  await page.fill("#levelPrice", "450");
  await page.click("#levelForm .primary");
  await page.getByText("watching", { exact: true }).waitFor();
  await page.click("#search");
  await page.fill("#filter", "MSFT TAPE");
  await page.press("#filter", "Enter");
  assert.match(await page.textContent("#instrument"), /MSFT/);
  await page.getByText("Bid size", { exact: true }).waitFor();
  await page.click("#search");
  await page.fill("#filter", "AAPL POS");
  await page.press("#filter", "Enter");
  assert.match(await page.textContent("#instrument"), /^AAPL /);
  await page.click("#candles");
  await page.check("#guard");
  await page.click("#costs summary");
  await page.fill("#fee", "1");
  await page.click("#place");
  await page.click("#step");
  await page.locator("[data-cancel]").first().waitFor();
  assert.match(await page.textContent("#grid"), /OCO/);
  await page.click('[data-tab="Performance"]');
  assert.match(await page.textContent("#grid"), /\$0\.10/);
  await page.click('[data-tab="Positions"]');
  assert.equal(await units.textContent(), "20");
  assert.equal(await page.locator("#grid [data-name]").first().textContent(), "AAPL");
  await page.click("#connect");
  await page.fill("#key", "PKfixture12345");
  await page.fill("#secret", "stream-fixture-12345");
  await page.click("#login button");
  await page.waitForFunction(
    () => document.querySelector("#feed").textContent === "IEX",
  );
  await page.click("#iv-open");
  await page.locator("#iv-news a").waitFor();
  await page.fill("#iv-name", "DEMO");
  await page.click(".iv-go");
  await page.locator("#iv-add").waitFor();
  await page.click("#iv-add");
  assert.match(await page.textContent("#instrument"), /DEMO/);
  await page.click('#watch [data-name="AAPL"]');
  await page.evaluate(() => window.fixture.tick(0));
  await page.fill("#qty", "2");
  // Force the same ticket refresh as a quote between press and release.
  // Replacing the label here used to swallow the click in WebKit.
  await page.locator("#place").evaluate((button) => {
    button.addEventListener(
      "mousedown",
      () => document.getElementById("qty").dispatchEvent(new Event("input")),
      { once: true },
    );
  });
  await page.click("#place");
  assert.equal(
    await page.textContent("#insight"),
    "Accepted for the next quote.",
  );
  await page.evaluate(() => window.fixture.tick(-30000));
  await page.click('[data-tab="Positions"]');
  assert.equal(await units.count(), 0);
  await page.evaluate(() => window.fixture.tick(1000));
  await page.waitForFunction(
    () =>
      document.querySelector("tbody tr td:nth-child(2)")?.textContent === "2",
  );
  assert.equal(await units.textContent(), "2");
  assert.equal(
    await page.evaluate(() => JSON.stringify(localStorage).includes("fixture")),
    false,
  );
  await page.click("#connect");
  assert.equal(await units.textContent(), "20");
  assert.equal(await page.locator("#grid [data-name]").first().textContent(), "AAPL");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
}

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
      const contrast = await page
        .getByLabel("Trade thesis")
        .evaluate((field) => {
          const label = getComputedStyle(field, "::placeholder");
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          const luminance = () =>
            [...ctx.getImageData(0, 0, 1, 1).data]
              .slice(0, 3)
              .reduce((sum, channel, i) => {
                const v = channel / 255;
                const linear =
                  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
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
      await checkStream(page);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        width,
        "gap, keyboard chart, reset, partial fill and streaming terminal passed",
      );
      await page.close();
      console.log(
        engine.name(),
        width,
        "testing workspace navigation and keyboard edits",
      );
      await checkWorkspace(browser, width);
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
