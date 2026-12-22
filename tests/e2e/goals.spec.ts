import { test, expect } from "@playwright/test";
test("saves a goal, records a contribution and forecasts the deadline", async ({
  page,
}) => {
  await page.goto("/signup");
  await page
    .getByLabel("Email", { exact: true })
    .fill("goals-" + Date.now() + "@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a strong browser password");
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.getByRole("link", { name: "Goals", exact: true }).click();
  await page.getByLabel("Goal name").fill("Europe trip");
  await page.getByLabel("Target (CAD)").fill("500");
  await page.getByLabel("Target month").fill("2027-06");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(
    page.getByRole("heading", { name: "Europe trip" }),
  ).toBeVisible();
  await page.getByLabel("Record savings or withdrawal").fill("100");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(
    page.getByText("$100.00 / $500.00", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Monthly income").fill("1000");
  await page.getByLabel("Monthly expenses").fill("800");
  await page.getByLabel("First full month").fill("2027-01");
  await page.getByRole("button", { name: "Run forecast" }).click();
  await expect(page.getByText("Funding date: 2027-02")).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("$100.00 / $500.00", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Reporting currency").selectOption("USD");
  await expect(page.getByText("No active USD goals yet.")).toBeVisible();
});
test("compares a wealth scenario and warns when cash cannot cover a deadline", async ({
  page,
}) => {
  await page.goto("/signup");
  await page
    .getByLabel("Email", { exact: true })
    .fill("wealth-" + Date.now() + "@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a strong browser password");
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.getByRole("link", { name: "Goals", exact: true }).click();
  await page.getByRole("button", { name: "Wealth planner" }).click();
  await page.getByRole("button", { name: "Pin baseline" }).click();
  await page.getByLabel("Wealth target").fill("5000000");
  await page.getByRole("button", { name: "Restore inputs" }).click();
  await expect(page.getByLabel("Wealth target")).toHaveValue("1000000");
  await page.getByText("Timing & one-time cost").click();
  await page.getByLabel("Due in month").fill("1");
  await page.getByLabel("Extra cost").fill("50000");
  await expect(page.getByText("A deadline sets the minimum")).toBeVisible();
  await expect(page.getByText(/Current income falls short/)).toBeVisible();
  await page.getByText("Year-by-year balances").click();
  await expect(page.locator(".wp tbody tr")).toHaveCount(19);
  for (const width of [1360, 850, 390, 320]) {
    await page.setViewportSize({ width, height: 880 });
    const panel = page.locator(".wp");
    await expect(panel).toBeVisible();
    expect(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  }
});
test("saves a version and moves between planning, stress and trade tools", async ({
  page,
}) => {
  await page.goto("/signup");
  await page
    .getByLabel("Email", { exact: true })
    .fill("workspace-" + Date.now() + "@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("a strong browser password");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Sign up").click();
  await page.getByRole("link", { name: "Goals", exact: true }).click();
  await button("Wealth planner").click();
  await button("Save plan").click();
  await expect(page.getByText(/Saved v1/)).toBeVisible();
  await button("Job offers").click();
  await button("Use Offer A recurring budget").click();
  await expect(
    page.getByLabel("Spending / month", { exact: true }),
  ).toHaveValue("3590.00");
  await button("History").click();
  await button("Compare to draft").click();
  await expect(page.getByText("Monthly change")).toBeVisible();
  await button("Reopen copy").click();
  await expect(
    page.getByLabel("Spending / month", { exact: true }),
  ).toHaveValue("3500");
  await button("Stress test").click();
  await button("Run simulation").click();
  await expect(page.getByText("Terminal outcomes")).toBeVisible();
  await button("Paper desk").click();
  await button("Buy next open").click();
  await expect(page.getByText("Filled", { exact: true }).first()).toBeVisible();
  await button("Strategy lab").click();
  await expect(page.getByText("Execution journal")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 850 });
  for (const name of [
    "Options",
    "Portfolio",
    "Rate watch",
    "Cash calendar",
    "Break-even",
    "Strategy lab",
    "History",
    "Overview",
    "Paper desk",
    "Job offers",
    "Balance sheet",
    "Data health",
    "Stress test",
  ]) {
    await page.getByLabel("Select workspace").selectOption({ label: name });
    if (name === "Data health") {
      await page.getByText("Decision Replay", { exact: true }).click();
      await button("Save report").click();
      await expect(page.getByText(/No verdict change/)).toBeVisible();
      await button("Load recent reports").click();
      await button("Compare revisions").click();
      await expect(page.getByText(/No relevant changes/)).toBeVisible();
    }
    const root = page.locator(".mx");
    expect(
      await root.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      name,
    ).toBe(true);
  }
});
