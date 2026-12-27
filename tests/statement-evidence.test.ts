import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
  reviewCases,
  type Ledger,
} from "../apps/web/src/lib/statement-evidence";

const account = "20000000-0000-0000-0000-000000000001";
const date = "2024-02-29";
const movement = {
  date,
  count: 2,
  credits: 0,
  debits: 2500,
  net: -2500,
  balance: 0,
};
const expected = createHash("sha256")
  .update("postings.v2|" + account + "|CAD|" + date + "|-1250,-1250")
  .digest("hex");
const ledger: Ledger = {
  ...movement,
  from: date,
  to: date,
  currency: "CAD",
  opening: 2500,
  closing: 0,
  computed: 0,
  difference: 0,
  daily: [movement],
  postingVersions: { [date]: expected },
};
const file = (a: number) => ({
  daily: [movement],
  difference: 0,
  trace: [-a, a - 2500].map((amount, i) => ({
    line: i + 2,
    amount,
    day: date,
    balance: null,
    expected: null,
  })),
});

it("distinguishes all 1,249 alternative pairs even though the totals always agree", async () => {
  const versions = new Set<string>();
  for (let cents = 1; cents <= 1250; cents++) {
    const cases = await reviewCases(account, null, file(cents), ledger);
    if (cents === 1250) expect(cases).toEqual([]);
    else {
      expect(cases).toHaveLength(1);
      expect(cases[0].reason).toBe("split");
      versions.add(cases[0].evidence);
    }
  }
  expect(versions.size).toBe(1249);
});
it("excludes source order but binds the imported account and the matched scope", async () => {
  const key = async (first: number, user: string) =>
    (await reviewCases(account, user, file(first), ledger))[0].evidence;
  expect(await key(1200, "A")).toBe(await key(1300, "A"));
  expect(await key(1200, "A")).not.toBe(await key(1200, "B"));
  await expect(
    reviewCases(account, null, file(1200), { ...ledger, postingVersions: {} }),
  ).rejects.toThrow("Missing account evidence");
});
