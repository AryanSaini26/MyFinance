import { afterEach, expect, it, vi } from "vitest";
import {
  sessionCookie,
  sessionToken,
  limitAuth,
} from "../apps/web/src/lib/auth";
import { hashPassword, decryptToken } from "../apps/web/src/lib/security";
import { transaction, db } from "../apps/web/src/lib/db";
import { rates } from "../apps/web/src/lib/routes/rates";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("discards the connection after a failed rollback and preserves the first error", async () => {
  vi.stubEnv("DATABASE_URL", "postgres://localhost/test");
  const release = vi.fn();
  const c = {
    query: vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(Error("rollback")),
    release,
  };
  vi.spyOn(db(), "connect").mockImplementation((async () => c) as never);
  const first = Error("write");
  await expect(
    transaction(async () => {
      throw first;
    }),
  ).rejects.toBe(first);
  expect(release).toHaveBeenCalledExactlyOnceWith(true);
  expect(db().listenerCount("error")).toBeGreaterThan(0);
});
it("uses host cookies only on HTTPS and rejects short tokens", () => {
  vi.stubEnv("COOKIE_SECURE", "true");
  expect(sessionCookie("hi")).toMatch(
    /^__Host-myfinance_session=hi; Path=\/;.*Secure$/,
  );
  expect(
    sessionToken(
      new Request("https://example.org", {
        headers: { cookie: "myfinance_session=old" },
      }),
    ),
  ).toBe("");
  expect(() => decryptToken(Buffer.alloc(27).toString("base64"))).toThrow(
    "Invalid encrypted token",
  );
});
it("bounds concurrent password computations, then releases slots", async () => {
  const pending = Array.from({ length: 4 }, () => hashPassword("placeholder"));
  await expect(hashPassword("test")).rejects.toMatchObject({ status: 429 });
  await Promise.all(pending);
  await expect(hashPassword("ok")).resolves.toMatch(/^scrypt/);
}, 15000);
it("limits the source before making a new per-address tracking row", async () => {
  vi.stubEnv("DATABASE_URL", "postgres://localhost/test");
  vi.stubEnv("TRUST_PROXY_IP", "true");
  const query = vi.fn(async (_sql: string) => ({ rows: [{ attempts: 41 }] }));
  vi.spyOn(db(), "query").mockImplementation(query as never);
  await expect(
    limitAuth(
      "user@example.org",
      new Request("https://example.org", {
        headers: { "x-real-ip": "192.0.2.1" },
      }),
    ),
  ).rejects.toMatchObject({ status: 429 });
  expect(
    query.mock.calls.filter((c) => String(c[0]).includes("INSERT")),
  ).toHaveLength(1);
});
it("shares a pending feed read but releases the rejected promise", async () => {
  const fetcher = vi.fn().mockRejectedValue(Error("feed down"));
  vi.stubGlobal("fetch", fetcher);
  await Promise.allSettled([rates(), rates()]);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await expect(rates()).rejects.toMatchObject({ status: 503 });
  expect(fetcher).toHaveBeenCalledTimes(4);
});
