import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
for (const width of [320, 390, 1320]) {
  test(
    "payday, delay and portable inputs at " + width,
    async ({ page }, info) => {
      await page.setViewportSize({ width, height: 844 });
      const mutations: string[] = [];
      page.on("request", (r) => {
        if (r.method() !== "GET") mutations.push(r.url());
      });
      await page.goto("/payday/index.html");
      const status = page.locator("#status");
      await expect(status).toContainText("$130");
      const fits = async () =>
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
      await fits();
      await page.screenshot({
        path: "test-results/studio/payday-" + width + ".jpg",
        fullPage: true,
      });
      await page.getByRole("button", { name: "7 days late" }).press("Enter");
      await expect(status).toContainText("Extra cash needed");
      await expect(status).toContainText("$15");
      await page.getByText("View balance by date").click();
      const cash = page.getByLabel("Starting cash", { exact: true });
      await cash.fill("999999.99");
      await fits();
      await cash.fill("2100.123");
      await expect(page.locator("#save")).toBeDisabled();
      await expect(page.locator("#view")).toBeHidden();
      await cash.fill("2512.04");
      await expect(status).toContainText("$397.04");
      const pending = page.waitForEvent("download");
      await page.locator("#save").click();
      const out = info.outputPath("budget.json");
      await (await pending).saveAs(out);
      expect(JSON.parse(await readFile(out, "utf8")).inputs.cash).toBe(
        "2512.04",
      );
      await page.locator("#reset").click();
      await expect(cash).toHaveValue("2100");
      await page.locator("#upload").setInputFiles(out);
      await expect(cash).toHaveValue("2512.04");
      await page.locator("#upload").setInputFiles({
        name: "bad.json",
        mimeType: "application/json",
        buffer: Buffer.from("{}"),
      });
      await expect(page.locator("#notice")).toContainText("unchanged");
      await expect(cash).toHaveValue("2512.04");
      expect(new URL(page.url()).search).toBe("");
      expect(mutations).toEqual([]);
      await fits();
    },
  );
}
