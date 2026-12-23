import { cents } from "./goal-plan";
import type { Sheet } from "./statement";

// Compare imported rows on equal calendar days. Don't substitute an older
// statement for a missing month, or project a partial statement forward.
export function spendingPace(sheet: Sheet, month: string, category = "") {
  const [year, m] = month.split("-").map(Number);
  const prior =
    String(m === 1 ? year - 1 : year).padStart(4, "0") +
    "-" +
    String(m === 1 ? 12 : m - 1).padStart(2, "0");
  const rows = sheet.rows.filter((row) => row.date.startsWith(month + "-"));
  const days = Number(rows[0]?.date.slice(-2) ?? 1);
  const calendar = (key: string) => {
    const totals = Array<bigint>(days + 1).fill(0n);
    const categories = new Map<string, bigint>();
    let income = 0n,
      posted = 0;
    for (const row of sheet.rows) {
      if (
        row.pending ||
        row.category_id === "transfer" ||
        !row.date.startsWith(key + "-")
      )
        continue;
      const day = Number(row.date.slice(-2));
      if (day > days) continue;
      posted++;
      const value = cents(row.amount);
      if (value > 0n) {
        income += value;
        continue;
      }
      for (const part of row.split) {
        categories.set(
          part.name,
          (categories.get(part.name) ?? 0n) + part.amount,
        );
        if (!category || category === part.name) totals[day] += part.amount;
      }
    }
    for (let i = 1; i <= days; i++) totals[i] += totals[i - 1];
    return { totals, categories, posted, income };
  };
  const now = calendar(month),
    before = calendar(prior);
  const categories = [...now.categories].sort((a, b) => Number(b[1] - a[1]));
  const purchases = rows.filter(
    (row) =>
      !row.pending &&
      row.category_id !== "transfer" &&
      cents(row.amount) < 0n &&
      (!category || row.split.some((x) => x.name === category)),
  );
  const pending = rows.filter(
    (row) =>
      row.pending && row.category_id !== "transfer" && cents(row.amount) < 0n,
  );
  return { now, before, prior, categories, days, purchases, pending };
}
