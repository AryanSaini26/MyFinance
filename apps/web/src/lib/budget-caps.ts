import { cents, decimal } from "./goal-plan";
export function amount(s: string) {
  if (!/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(s))
    throw Error("Enter a nonnegative amount with up to two decimal places.");
  return cents(s);
}
export function caps(rows: { category: string; value: string }[]) {
  const seen = new Set<string>();
  return rows
    .flatMap((r) => {
      if (r.value === "") return [];
      const key = r.category.trim();
      if (!key || key.length > 100 || /[\r\n]/.test(key) || seen.has(key))
        throw Error("Use a unique name for each category.");
      seen.add(key);
      return [
        '"' + key.replaceAll('"', '""') + '",' + decimal(amount(r.value)),
      ];
    })
    .join("\n");
}
