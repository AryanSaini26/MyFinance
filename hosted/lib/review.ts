import { cents, decimal, type GoalInput } from "./goal-plan";
import type { WealthInput } from "./wealth-plan";
import { solveWealth } from "./wealth-plan";
export function amount(s: string) {
  if (!/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(s))
    throw Error("Enter a nonnegative amount with up to two decimal places.");
  return cents(s);
}
export function room(
  start: string,
  used: string,
  proposal: string,
  transfer = "0",
) {
  const left = amount(start) - amount(used) - amount(transfer);
  return { left, after: left - amount(proposal) };
}
const max = (a: bigint, b: bigint) => (a > b ? a : b);
function month(s: string) {
  return +s.slice(0, 4) * 12 + +s.slice(5);
}
export function review(
  p: WealthInput,
  goals: GoalInput[],
  annual: string,
  cut: string,
) {
  const reserve = (amount(annual) + 11n) / 12n;
  const spending = amount(p.expenses) - amount(cut);
  if (spending < 0n) throw Error("The spending cut exceeds current expenses.");
  const out = spending + reserve;
  if (out >= 100000000000000n) throw Error("Reduce the annual reserve.");
  const income = amount(p.takeHome),
    cash = income - out;
  const queue = goals
    .map((g) => ({
      ...g,
      months: month(g.due_month) - month(p.start) + 1,
      left: max(0n, amount(g.target) - amount(g.saved)),
    }))
    .filter((g) => g.left > 0n)
    .sort((a, b) => a.months - b.months);
  const obligations = queue
    .map((g) => ({ n: g.months, left: g.left }))
    .concat({ n: p.costMonth, left: amount(p.cost) })
    .sort((a, b) => a.n - b.n);
  let total = 0n,
    need = 0n;
  for (const x of obligations) {
    const n = BigInt(Math.max(1, x.n));
    total += x.left;
    need = max(need, (total + n - 1n) / n);
  }
  const forecast = solveWealth(
    { ...p, expenses: decimal(out), includeGoals: true },
    goals,
  );
  const required = max(need, amount(forecast.takeHome) - out);
  let pool = max(0n, cash < need ? cash : need),
    committed = 0n;
  const targets = queue.map((g) => {
    if (g.months >= p.costMonth && committed === 0n) {
      committed = amount(p.cost);
      pool = max(0n, pool - committed);
    }
    const allocation = pool > g.left ? g.left : pool;
    pool -= allocation;
    return { ...g, allocation };
  });
  return {
    out,
    reserve,
    income,
    spending,
    cash,
    targets,
    need,
    required,
    margin: cash - required,
    weekly: (max(0n, cash - required) * 12n) / 52n,
    later: forecast.later,
  };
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
export const topics = [
  "budget",
  "goals",
  "spending",
  "tax",
  "purchase",
  "other",
] as const;
export type Topic = (typeof topics)[number];
export function intent(q: string): Topic {
  if (/afford|purchase|buy|one.time/i.test(q)) return "purchase";
  if (/tfsa|rrsp|fhsa|tax|room/i.test(q)) return "tax";
  if (/goal|fund|target|deadline|behind/i.test(q)) return "goals";
  if (
    /categor|overspen[dt]|spent|statement|expense|grocer|dining|merchant|cut/i.test(
      q,
    )
  )
    return "spending";
  if (/budget|save|left|margin|spend|week|cash|surplus|income|money/i.test(q))
    return "budget";
  return "other";
}
// A local model can only choose an existing calculator. No model-generated amounts.
export async function classify(
  question: string,
  model: {
    prompt(
      text: string,
      options: { responseConstraint: object },
    ): Promise<string>;
  },
): Promise<Topic> {
  const schema = {
    type: "object",
    properties: { topic: { type: "string", enum: [...topics] } },
    required: ["topic"],
    additionalProperties: false,
  };
  const res = await model.prompt(
    "Classify this personal finance question. Use budget for monthly or weekly headroom, goals for deadlines, spending for category problems, tax for contribution room, purchase for a one-time cost, other if unsupported. Question: " +
      JSON.stringify(question),
    { responseConstraint: schema },
  );
  const x = JSON.parse(res).topic;
  return topics.includes(x) ? x : "other";
}
