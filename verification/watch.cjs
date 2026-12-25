// Run after installing Playwright's Chromium. No provider, user files or real credentials.
const assert = require("node:assert/strict");
const { buildSync } = require("esbuild");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");
const opts = {
  bundle: true,
  write: false,
  tsconfig: "hosted/tsconfig.json",
  alias: { "@": path.resolve("hosted") },
};
const ui = buildSync({
  ...opts,
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    // Resolve React and its renderer from the same installation as the component.
    resolveDir: path.resolve("hosted"),
    loader: "tsx",
    contents: `
import {createRoot} from "react-dom/client"
import Bank from "./finance/bank-sync"
const base={name:"Test",plan:{currency:"CAD",start:"2027-01",target:"500000",invested:"10000",takeHome:"6000",expenses:"3500",years:15,returnBps:500,inflationBps:0,cost:"0",costMonth:12,includeGoals:true},goals:[]}
window.showOpenFilePicker=async()=>[{getFile:async()=>new File([window.fixture],"test.csv")}]
createRoot(document.getElementById("root")).render(<Bank send={()=>{}} base={base} openPlan={()=>{}} onFlow={v=>window.result=v}/>)
`,
  },
}).outputFiles[0].text;
const server = buildSync({
  ...opts,
  platform: "node",
  format: "cjs",
  entryPoints: ["hosted/lib/bank-service.ts"],
}).outputFiles[0].text;
const mod = { exports: {} };
new Function("module", "exports", "require", server)(mod, mod.exports, require);
const sql = new DatabaseSync(":memory:");
sql.exec(fs.readFileSync("hosted/drizzle/0000_fuzzy_bruce_banner.sql", "utf8"));
const DB = {
  prepare: (s) => ({
    bind: (...params) => {
      const q = sql.prepare(s);
      return {
        first: () => q.get(...params),
        run: () => ({ meta: q.run(...params) }),
      };
    },
  }),
};
if (process.argv.includes("--compile")) {
  console.log("Bank browser harness built");
  process.exit(0);
}
async function run() {
  const browser = await require("@playwright/test").chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const origin = "https://myfinance.test";
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let posts = 0;
    await page.route("**/*", async (route) => {
      const req = route.request();
      if (req.url() === origin + "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script src="/test.js"></script>',
        });
      if (req.url() === origin + "/test.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: ui,
        });
      if (req.url() !== origin + "/api/bank") return route.abort();
      if (req.method() === "POST") posts++;
      const res = await mod.exports.bankService(
        new Request(req.url(), {
          method: req.method(),
          headers: { origin, "Content-Type": "application/json" },
          body: req.postData() ?? undefined,
        }),
        { DB },
        "synthetic",
      );
      return route.fulfill({
        status: res.status,
        contentType: "application/json",
        body: await res.text(),
      });
    });
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    const net = (expected) =>
      page.waitForFunction(
        (value) => window.result?.budget?.net === value,
        expected,
      );
    const date = new Date();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - 1);
    const day = date.toISOString().slice(0, 10);
    const fixture = (expense, account = "Main") =>
      page.evaluate(
        (text) => {
          window.fixture = text;
        },
        [
          "id,date,account,description,amount,category,status",
          ["a", day, account, "Pay", 3800, "Income", "posted"].join(","),
          ["b", day, account, "Rent", -expense, "Rent", "posted"].join(","),
        ].join("\n"),
      );
    const poll = () =>
      page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    await page.goto(origin);
    await click("Try example");
    await click("Match transfer");
    await click("Link plan");
    await net("2590.00");
    await click("Sync example");
    await net("2490.00");
    await click("Exit example");
    assert.equal(posts, 0);
    await fixture(1100);
    await click("Link local file");
    await click("Save & reconcile");
    await click("Link plan");
    await net("2700.00");
    await page.reload();
    await net("2700.00");
    await fixture(1100);
    await click("Link local file");
    await click("Approve unchanged file");
    await click("Watch linked file");
    await page.getByRole("button", { name: "Stop watching file" }).waitFor();
    await fixture(1200);
    await poll();
    await net("2600.00");
    const written = posts;
    await fixture(1700, "Different");
    await poll();
    await page.getByText(/File checks stopped/).waitFor();
    assert.equal(posts, written);
    await net("2600.00");
    await click("Unlink plan");
    await page.waitForFunction(() => window.result === null);
    await page.reload();
    await page
      .getByRole("button", { name: "Link plan", exact: true })
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Chromium passed private link persistence, unchanged file reapproval, changed rent, unexpected account rejection, unlink and isolated demo",
    );
  } finally {
    await browser.close();
    sql.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
