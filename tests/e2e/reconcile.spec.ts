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

test("same-day changes reopen the review, while reorder, checkpoints and closing edits preserve independent work", async ({
  page,
}) => {
  test.setTimeout(60000);
  const post = async (path: string, data: unknown) => {
    const response = await page.request.post("/api/" + path, {
      headers: { Origin: "http://localhost:3000" },
      data,
    });
    expect(response.ok()).toBeTruthy();
  };
  await post("auth/register", {
    email: crypto.randomUUID() + "@example.test",
    password: "disposable sandbox test",
  });
  const [{ id: accountId }] = await (
    await page.request.get("/api/accounts")
  ).json();
  for (const [date, amount] of [
    ["2024-02-27", "200.00"],
    ["2024-02-28", "-12.50"],
    ["2024-02-28", "-12.50"],
  ]) {
    await post("transactions", {
      accountId,
      date,
      amount,
      description: "Fixture",
    });
  }
  await page.goto("/dashboard/transactions");
  await page.locator("#account-check-account").selectOption(accountId);
  const state = page.locator("#review-state"),
    result = page.locator("#account-check-result");
  async function compare(
    a: number,
    b: number,
    close = 1200 - a - b,
    balance = 1200,
  ) {
    const csv = [
      "Date,Amount,Balance",
      "2024-02-27,200," + balance,
      "2024-02-28,-" + a + "," + (1200 - a),
      "2024-02-28,-" + b + "," + (1200 - a - b),
    ].join("\n");
    await page.locator("#account-check-file").setInputFiles({
      name: "example.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
    await expect(page.locator("#account-check-to")).toHaveValue("2024-02-28");
    await page.locator("#account-check-opening").fill("1000");
    await page.locator("#account-check-closing").fill(String(close));
    await page.locator("#account-check-run").click();
    await expect(result).toHaveAttribute("data-state", "review");
    await expect(state).toContainText("Revision");
  }
  await compare(5, 20);
  await expect(result).toContainText("Same daily totals, different purchases");
  await compare(5, 21);
  await result.getByRole("button", { name: "Posting delay" }).click();
  await expect(state).toContainText("Posting delay · Revision 1");
  await compare(21, 5);
  await expect(state).toContainText("Posting delay · Revision 1");
  await compare(12, 14);
  await expect(state).toContainText("Awaiting review · Revision 0");
  await expect(result).toContainText("Previous evidence · Posting delay");
  await compare(12.5, 12.5, 1175.01);
  await expect(result).toContainText("Closing balance");
  await result.getByRole("button", { name: "Unresolved" }).click();
  await expect(state).toContainText("Unresolved · Revision 1");
  await compare(12.5, 12.5, 1175, 1199.99);
  await expect(result).toContainText("Running balance · 1 mismatch");
  await expect(state).toContainText("Awaiting review · Revision 0");
});

test("a private forecast previews the reserve and follows a linked payment and its reversal", async ({
  page,
}) => {
  test.setTimeout(60000);
  const headers = { Origin: "http://localhost:3000" };
  const register = await page.request.post("/api/auth/register", {
    headers,
    data: {
      email: crypto.randomUUID() + "@example.test",
      password: "disposable sandbox test",
    },
  });
  expect(register.ok()).toBeTruthy();
  const [account] = await (await page.request.get("/api/accounts")).json();
  const debit = await page.request.post("/api/transactions", {
    headers,
    data: {
      accountId: account.id,
      date: "2026-02-12",
      amount: "-30.00",
      description: "Example instalment",
    },
  });
  expect(debit.ok()).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/transactions");
  await page.locator("#account-check-account").selectOption(account.id);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Review bills").click();
  const panel = page
    .locator("fieldset")
    .filter({ has: page.locator('[aria-label="Invoice by amount still due"]') })
    .last();
  await panel.getByLabel("First day").fill("2026-02-01");
  await panel.getByLabel("Opening balance").fill("100");
  await button("Load forecast").click();
  const view = page.locator("#bill-outlook");
  await expect(view).toContainText("Closing cash 70.00");
  await panel.getByLabel("Due date").fill("2026-02-16");
  await panel.getByLabel("Invoice total").fill("60");
  await expect(view).toContainText("70.00 → 10.00");
  await button("Create invoice").click();
  await expect(view).toContainText("unpaid 60.00 = 10.00");
  await panel.getByLabel("Recent posted entry").selectOption({ index: 1 });
  await panel.getByLabel("Amount to link").fill("30");
  await expect(view).toContainText("10.00 → 40.00");
  await expect(
    panel.getByText("Lowest daily close 10.00 → 40.00"),
  ).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Confirm link").click();
  await expect(view).toContainText("unpaid 30.00 = 40.00");
  await button("Reverse entry 2").click();
  await expect(view).toContainText("unpaid 60.00 = 10.00");
  await panel.getByLabel("Forecast period").selectOption("90");
  await expect(view).toHaveCount(0);
});
