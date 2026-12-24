import { expect, test } from "@playwright/test";
for (const width of [390, 1320]) {
  test("sandbox navigation and reflow at " + width, async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fits = async (route: string) => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      );
      expect(overflow, route).toBeLessThanOrEqual(1);
      await page.screenshot({
        path:
          "test-results/studio/" +
          width +
          "-" +
          (route.slice(1).replaceAll("/", "-") || "home") +
          ".jpg",
        quality: 78,
      });
    };
    for (const route of ["/", "/signin", "/reset-password", "/signup"]) {
      await page.goto(route);
      await expect(page.locator("main h1")).toBeVisible();
      await fits(route);
    }
    await page
      .getByLabel("Email", { exact: true })
      .fill("layout-" + crypto.randomUUID() + "@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("disposable sandbox test");
    await page.getByRole("button", { name: "Sign up", exact: true }).click();
    await expect(
      page.getByText("Overall Transactions", { exact: true }),
    ).toBeVisible();
    await fits("/dashboard");
    for (const section of ["Transactions", "Budget", "Goals", "Profile"]) {
      const route = "/dashboard/" + section.toLowerCase();
      await page.goto(route);
      await expect(page.locator("#dashboard-content")).toHaveAttribute(
        "aria-label",
        section,
      );
      await expect(
        page.getByLabel("Reporting currency", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: section, exact: true }),
      ).toBeVisible();
      if (width > 1200)
        await expect(
          page.locator('a[aria-current="page"]:visible'),
        ).toHaveCount(1);
      if (section === "Budget") {
        const form = page.getByRole("form", { name: "Save budget" });
        await form.getByLabel("Monthly amount").fill("125.50");
        await form.getByRole("button", { name: /Save budget for/ }).click();
        await expect(
          page.getByText("Remaining", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("$0.00 / $125.50", { exact: true }),
        ).toBeVisible();
      }
      await fits(route);
    }
  });
}
