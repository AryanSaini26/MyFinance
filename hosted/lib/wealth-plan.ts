import { z } from "zod/v4";
import { cents, decimal, type GoalInput } from "./goal-plan";
import { calendarMonth, currency, money } from "./validation";

const positiveOrZero = money.refine((v) => !v.startsWith("-"));
export const wealthInput = z
  .object({
    currency,
    start: calendarMonth,
    years: z.number().int().min(1).max(50),
    target: positiveOrZero.refine((v) => Number(v) > 0),
    invested: positiveOrZero,
    takeHome: positiveOrZero,
    expenses: positiveOrZero,
    returnBps: z.number().int().min(-1000).max(1500),
    inflationBps: z.number().int().min(0).max(1000),
    includeGoals: z.boolean(),
    cost: positiveOrZero,
    costMonth: z.number().int().min(1).max(600),
  })
  .strict()
  .refine(
    (v) =>
      v.costMonth <= 12 * v.years &&
      Number(v.start.slice(0, 4)) + v.years <= 9999,
  );
export type WealthInput = z.infer<typeof wealthInput>;
export type WealthResult = ReturnType<typeof solveWealth>;

// Floor the monthly growth factor to 12 decimal places using integer roots.
// Balances use cents, rounded half up after each monthly growth step.
const scale = 1_000_000_000_000n;
export function factor(bps: number) {
  const power = ((10000n + BigInt(bps)) * scale ** 12n) / 10000n;
  let l = 0n,
    h = 2n * scale;
  while (h - l > 1n) {
    const mid = (h + l) / 2n;
    if (mid ** 12n <= power) l = mid;
    else h = mid;
  }
  return l;
}
const index = (s: string) =>
  Number(s.slice(0, 4)) * 12 + Number(s.slice(5)) - 1;
const month = (n: number) =>
  String(Math.floor(n / 12)).padStart(4, "0") +
  "-" +
  String((n % 12) + 1).padStart(2, "0");
const max = (a: bigint, b: bigint) => (a > b ? a : b);

export function solveWealth(input: WealthInput, goals: GoalInput[]) {
  const p = wealthInput.parse(input);
  const count = p.years * 12,
    first = index(p.start);
  const growth = factor(p.returnBps);
  const opening = cents(p.invested),
    expenses = cents(p.expenses);
  const base = 10000n ** BigInt(p.years);
  const target =
    (cents(p.target) * BigInt(10000 + p.inflationBps) ** BigInt(p.years) +
      base / 2n) /
    base;
  const due = Array<bigint>(count).fill(0n);
  due[p.costMonth - 1] += cents(p.cost);
  let later = 0,
    overdue = 0;
  const included = [];
  for (const goal of p.includeGoals ? goals : []) {
    const left = cents(goal.target) - cents(goal.saved);
    if (left <= 0n) continue;
    const i = index(goal.due_month) - first;
    if (i >= count) {
      later++;
      continue;
    }
    if (i < 0) overdue++;
    due[Math.max(i, 0)] += left;
    included.push({
      name: goal.name,
      due: goal.due_month,
      remaining: decimal(left),
    });
  }
  // Every deadline prefix requires s * months >= cumulative costs.
  let total = 0n,
    floor = 0n,
    binding = 0;
  for (let i = 0; i < count; i++) {
    total += due[i];
    const minimum = (total + BigInt(i)) / BigInt(i + 1);
    if (minimum > floor) {
      floor = minimum;
      binding = i;
    }
  }
  const requiredCash = Array<bigint>(count + 1).fill(0n);
  // Reserve the least cash needed to cover future commitments. All other
  // surplus goes into the portfolio. This fixed policy also applies to losses.
  function project(budget: bigint, history?: string[], deposits?: string[]) {
    for (let i = count - 1; i >= 0; i--)
      requiredCash[i] = max(0n, requiredCash[i + 1] + due[i] - budget);
    let portfolio = opening,
      cash = 0n;
    let added = 0n;
    deposits?.push("0.00");
    history?.push(decimal(opening));
    for (let i = 0; i < count; i++) {
      const available = cash + budget - due[i];
      cash = requiredCash[i + 1];
      portfolio = (portfolio * growth + scale / 2n) / scale + available - cash;
      if (deposits) added += available - cash;
      if ((i + 1) % 12 === 0) {
        history?.push(decimal(portfolio));
        deposits?.push(decimal(added));
      }
    }
    return portfolio;
  }
  // For this policy, increasing the budget can only increase deposits:
  // deposit[i] = max(0,budget - due[i] - requiredCash[i+1]).
  // requiredCash never increases with budget. Positive growth preserves order.
  let low = floor,
    high = total + target;
  while (low < high) {
    const mid = (low + high) / 2n;
    if (project(mid) >= target) high = mid;
    else low = mid + 1n;
  }
  const needed = cents(p.takeHome) - expenses;
  const path: string[] = [],
    current: string[] = [];
  const requiredDeposits: string[] = [],
    currentDeposits: string[] = [];
  const final = project(low, path, requiredDeposits);
  let firstMiss: string | null = null,
    spent = 0n;
  for (let i = 0; i < count; i++) {
    spent += due[i];
    if (needed * BigInt(i + 1) < spent) {
      firstMiss = month(first + i);
      break;
    }
  }
  const projected =
    firstMiss === null
      ? decimal(project(needed, current, currentDeposits))
      : null;
  return {
    version: "wealth-v1",
    currency: p.currency,
    start: p.start,
    end: month(first + count - 1),
    target: decimal(target),
    required: decimal(low),
    takeHome: decimal(low + expenses),
    annual: decimal((low + expenses) * 12n),
    gap: decimal(low - needed),
    totalDue: decimal(total),
    floor: decimal(floor),
    binding: floor > 0n && low === floor ? month(first + binding) : null,
    firstMiss,
    final: decimal(final),
    projected,
    included,
    later,
    overdue,
    path,
    requiredDeposits,
    currentDeposits,
    current,
  };
}
