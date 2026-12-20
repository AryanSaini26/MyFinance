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
