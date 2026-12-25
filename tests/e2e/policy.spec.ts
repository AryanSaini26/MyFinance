import { expect, test } from "@playwright/test";

test("each document gets a fresh nonce shared by its hydration scripts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (entry) => {
    if (/content security policy/i.test(entry.text()))
      errors.push(entry.text());
  });
  let last = "";
  for (const path of ["/", "/signin"]) {
    const response = await page.goto(path);
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("form-action 'self'");
    const script = policy
      .split(";")
      .find((part) => part.trim().startsWith("script-src "));
    expect(script).not.toContain("'unsafe-inline'");
    const nonce = script?.match(/'nonce-([^']+)'/)?.[1];
    expect(nonce).toBeTruthy();
    expect(nonce).not.toEqual(last);
    last = nonce!;
    const inline = await page
      .locator("script:not([src])")
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (el) =>
              !el.getAttribute("type") ||
              el.getAttribute("type") === "text/javascript",
          )
          .map((el) => (el as HTMLScriptElement).nonce),
      );
    expect(inline.length).toBeGreaterThan(0);
    expect(new Set(inline)).toEqual(new Set([nonce]));
  }
  expect(errors).toEqual([]);
});
