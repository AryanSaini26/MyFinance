import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";
test("offline studio works with all network requests blocked", async ({
  page,
}, info) => {
  const file = info.outputPath("studio.html");
  execFileSync(process.execPath, ["scripts/build-offline.cjs", file]);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/^https?:/, (route) => route.abort());
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto(pathToFileURL(file).href);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(
    page.getByText("Your wealth plan", { exact: true }),
  ).toBeVisible();
  mkdirSync("test-results/studio", { recursive: true });
  await page.screenshot({
    path: "test-results/studio/overview.jpg",
    quality: 85,
  });
  await button("Cash calendar").click();
  await button("365 days").click();
  await page.getByLabel("Description", { exact: true }).fill("Course fees");
  await page.getByLabel("Signed amount", { exact: true }).fill("-1234");
  await button("Add event").click();
  await expect(
    page.getByText("Course fees", { exact: true }).first(),
  ).toBeVisible();
  const funding = page.getByText(/Goal funding · assign cash/);
  await funding.click();
  await page.getByLabel("Travel funding account").selectOption("1");
  await page.getByLabel("Travel priority").selectOption("1");
  await button("Save plan").click();
  await expect(page.getByText(/Saved v1/)).toBeVisible();
  await page.reload();
  await button("History").click();
  await button("Reopen copy").click();
  await button("Cash calendar").click();
  await expect(button("365 days")).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Course fees", { exact: true }).first(),
  ).toBeVisible();
  await funding.click();
  await expect(page.getByLabel("Travel funding account")).toHaveValue("1");
  await expect(page.getByLabel("Travel priority")).toHaveValue("1");
  await button("Portfolio").click();
  await page.getByLabel("Holdings CSV").fill("2027-01-01,X,BUY,2,50,0");
  await expect(page.getByText(/Add a final MARK/)).toBeVisible();
  await page
    .getByLabel("Holdings CSV")
    .fill("2027-01-01,X,BUY,2,50,0\n2027-01-02,X,MARK,2,75,0");
  await button("Use value as starting investments").click();
  await expect(
    page.getByLabel("Starting investments", { exact: true }),
  ).toHaveValue("150.00");
  await button("Options").click();
  await button("Write").click();
  await expect(page.getByText("Unbounded", { exact: true })).toBeVisible();
  await button("Put").click();
  await expect(page.getByText("Unbounded", { exact: true })).toHaveCount(0);
  await button("Strategy lab").click();
  await button("Momentum").click();
  await page.screenshot({ path: "test-results/studio/lab.jpg", quality: 85 });
  const exportRun = page.waitForEvent("download");
  await button("Export run and journal").click();
  expect((await exportRun).suggestedFilename()).toBe("backtest.json");
  await button("Paper desk").click();
  await button("Buy next open").click();
  await button("Sell next open").click();
  await expect(
    page.getByRole("cell", { name: "Sell", exact: true }),
  ).toBeVisible();
  await button("Stress test").click();
  await button("Run simulation").click();
  await expect(
    page.getByText("Terminal outcomes", { exact: true }),
  ).toBeVisible();
  await button("Job offers").click();
  await page.getByLabel("RRSP deduction", { exact: true }).fill("2000");
  await page.getByLabel(/I checked eligibility/).check();
  await expect(
    page.getByText("Reduction within horizon", { exact: true }),
  ).toBeVisible();
  await button("Rate watch").click();
  await page.getByLabel("Promo days", { exact: true }).fill("45");
  await expect(page.getByText(/Offline mode/)).toBeVisible();
  await button("History").click();
  await button("Archive").click();
  await page.getByLabel("Include archived").check();
  await button("Unarchive").click();
  await page.setViewportSize({ width: 360, height: 850 });
  for (const label of [
    "Overview",
    "Spending",
    "Plan",
    "Job offers",
    "Balance sheet",
    "Portfolio",
    "Options",
    "Strategy lab",
    "Stress test",
    "Cash calendar",
    "Break-even",
    "Rate watch",
    "History",
    "Paper desk",
  ]) {
    await page.getByLabel("Select workspace").selectOption({ label });
    const root = page.locator(".mx");
    expect(
      await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      label,
    ).toBe(true);
    if (label === "Overview")
      await page.screenshot({
        path: "test-results/studio/mobile.jpg",
        quality: 85,
      });
  }
  expect(errors).toEqual([]);
});

test("links spending to a draft, reviews recurring charges and restores a saved export", async ({
  page,
}, info) => {
  const file = info.outputPath("flow.html");
  execFileSync(process.execPath, ["scripts/build-offline.cjs", file]);
  await page.route(/^https?:/, (route) => route.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto(pathToFileURL(file).href);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Spending").click();
  await expect(page.getByText(/7 pending or transfer/)).toBeVisible();
  await button("Weekly").click();
  await button("Monthly").click();
  await page.getByText("Import or edit transactions", { exact: true }).click();
  await page.getByLabel("Statement CSV").fill("bad");
  await expect(page.getByText(/Use the header shown/)).toBeVisible();
  await button("Load fictional rows").click();
  await page.getByText("Import or edit transactions", { exact: true }).click();
  mkdirSync("test-results/studio", { recursive: true });
  await page.screenshot({
    path: "test-results/studio/spending.jpg",
    quality: 85,
  });
  await button("Use 3 months in Plan").click();
  await expect(
    page.getByLabel("Spending / month", { exact: true }),
  ).toHaveValue("2455.67");
  await button("Cash calendar").click();
  await page.getByText("Review recurring payments", { exact: true }).click();
  await button("Find recurring bills").click();
  await expect(button("Review draft")).toHaveCount(2);
  const reasons = page.getByText("Why this bill?", { exact: true });
  await expect(reasons).toHaveCount(2);
  await reasons.first().click();
  await expect(reasons.first().locator("..").getByRole("listitem")).toHaveCount(
    3,
  );
  await button("Ignore").first().click();
  await expect(button("Review draft")).toHaveCount(1);
  await button("Undo ignore").click();
  await expect(button("Review draft")).toHaveCount(2);
  await button("Review draft").first().click();
  await expect(page.getByLabel("Description", { exact: true })).not.toHaveValue(
    "",
  );
  await button("Rate watch").click();
  await page.getByLabel("Locked days", { exact: true }).fill("400");
  await expect(page.getByText(/Funds would still be locked/)).toBeVisible();
  await button("Pin offer").click();
  await page.getByLabel("Deposit", { exact: true }).fill("200000");
  await expect(page.getByText(/Threshold reached/)).toBeVisible();
  await button("Save plan").click();
  await expect(page.getByText(/Saved v1/)).toBeVisible();
  await button("History").click();
  const out = page.waitForEvent("download");
  await button("Export").click();
  const saved = info.outputPath("copy.json");
  await (await out).saveAs(saved);
  await page.getByText("Restore an exported scenario", { exact: true }).click();
  await page
    .getByLabel("Import scenario", { exact: true })
    .setInputFiles(saved);
  await expect(page.getByText(/Opened an imported draft/)).toBeVisible();
  await button("History").click();
  await page.getByText("Local data controls", { exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await button("Delete local history").click();
  await expect(
    page.getByText("No saved scenarios yet.", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
