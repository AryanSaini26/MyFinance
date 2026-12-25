import { expect, test } from "@playwright/test";
for (const width of [390, 1320]) {
  test(
    "terminal panels and keyboard shortcuts at " + width,
    async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/terminal/index.html?panel=Orders");
      await expect(page.locator('[data-tab="Orders"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      if (width < 760) {
        for (const target of ["center", "right", "bottom"]) {
          await page.locator('[data-jump="' + target + '"]').press("Enter");
          await expect(page.locator("section." + target)).toBeFocused();
        }
      }
      const panels = page.locator("[data-tab]");
      await expect(panels).toHaveCount(8);
      for (const button of await panels.all()) {
        const key = await button.getAttribute("data-tab");
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        await expect(
          page.locator('[data-tab][aria-pressed="true"]'),
        ).toHaveCount(1);
        expect(new URL(page.url()).searchParams.get("panel")).toBe(
          key === "Positions" ? null : key,
        );
      }
      await page.reload();
      await expect(page.locator('[data-tab="Earnings"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.goto("/terminal/index.html?lesson=dividend#investor");
      await expect(page.locator("#iv-panel")).toBeVisible();
      await expect(page.locator("#iv-adjust")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.locator("#iv-close").click();
      await expect(page.locator("#iv-panel")).toBeHidden();
      expect(errors).toEqual([]);
    },
  );
}
