import { test, expect } from "@playwright/test";

test("a local statement exposes offsetting ledger errors without sending the CSV", async ({
  page,
}) => {
  test.setTimeout(60000);
  const headers = { Origin: "http://localhost:3000" };
  const registered = await page.request.post("/api/auth/register", {
    headers,
    data: {
      email: `statement-${crypto.randomUUID()}@example.test`,
      password: "disposable sandbox test",
    },
  });
  expect(registered.status()).toBe(201);
  const [account] = await (await page.request.get("/api/accounts")).json();
  for (const [date, amount] of [
    ["2024-02-27", "200.00"],
    ["2024-02-28", "-50.00"],
    ["2024-02-29", "-25.00"],
  ]) {
    const response = await page.request.post("/api/transactions", {
      headers,
      data: { accountId: account.id, date, amount, description: "Test entry" },
    });
    expect(response.status()).toBe(201);
  }
  await page.goto("/dashboard/transactions");
  const bodies: string[] = [];
  page.on("request", (req) => {
    if (req.postData()) bodies.push(req.postData()!);
  });
  const file = page.locator("#account-check-file");
  const run = page.locator("#account-check-run");
  const result = page.locator("#account-check-result");
  async function compare(first: string, last: string, balance: string) {
    await file.setInputFiles({
      name: "never-upload-file.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Date,Amount,Balance,Description\n" +
          "2024-02-27,200,1200,local-private-marker\n" +
          `2024-02-28,${first},${balance},local-private-marker\n` +
          `2024-02-29,${last},1125,local-private-marker`,
      ),
    });
    await page.locator("#account-check-account").selectOption(account.id);
    await expect(page.locator("#account-check-to")).toHaveValue("2024-02-29");
    await expect(result).toHaveCount(0);
    await page.locator("#account-check-opening").fill("1000");
    await page.locator("#account-check-closing").fill("1125");
    const request = page.waitForRequest("**/api/accounts/reconcile");
    await run.click();
    expect((await request).postDataJSON()).toEqual({
      accountId: account.id,
      currency: "CAD",
      from: "2024-02-27",
      to: "2024-02-29",
      opening: 100000,
      closing: 112500,
    });
  }
  await compare("-40", "-35", "1160");
  await expect(result).toHaveAttribute("data-state", "review");
  await expect(result).toContainText("2024-02-28");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    )
    .toBeLessThanOrEqual(1);
  const decision = result.locator("#review-state");
  const pick = (name: string) =>
    result.getByRole("button", { name, exact: true }).click();
  await pick("Posting delay");
  await expect(decision).toContainText("Posting delay · Revision 1");
  await pick("Later date");
  await pick("Correction needed");
  await expect(decision).toContainText("Correction needed · Revision 1");
  await pick("Earlier date");
  await pick("Undo decision");
  await expect(decision).toContainText("Awaiting review · Revision 2");
  await pick("Later date");
  await expect(decision).toContainText("Correction needed · Revision 1");
  await compare("-50", "-25", "1150");
  await expect(result).toHaveAttribute("data-state", "matched");
  await page.locator("#account-check-closing").fill("1125.01");
  await expect(result).toHaveCount(0);
  await run.click();
  await expect(result).toHaveAttribute("data-state", "review");
  await page.locator("#account-check-clear").click();
  await expect(result).toHaveCount(0);
  expect(bodies.join("")).not.toMatch(/local-private-marker|never-upload-file/);
});
