// Scenario math is intentionally separate from persistence and bank balances.
// BigInt cents preserve exactness even when totals exceed Number.MAX_SAFE_INTEGER.
export type GoalInput = {
  id: string;
  name: string;
  target: string;
  saved: string;
  due_month: string;
};
export function cents(value: string): bigint {
  if (!/^-?(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(value))
    throw new Error("Invalid decimal amount");
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  const result = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return negative ? -result : result;
}
export function decimal(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  return (
    sign +
    (absolute / 100n).toString() +
    "." +
    (absolute % 100n).toString().padStart(2, "0")
  );
}
function monthIndex(month: string): number {
  if (!/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Invalid month");
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
}
function monthName(index: number): string {
  return (
    String(Math.floor(index / 12)).padStart(4, "0") +
    "-" +
    String((index % 12) + 1).padStart(2, "0")
  );
}
export function forecastGoals(
  goals: GoalInput[],
  startMonth: string,
  monthlyIncome: string,
  monthlyExpenses: string,
  months: number,
) {
  const start = monthIndex(startMonth);
  if (
    !Number.isInteger(months) ||
    months < 1 ||
    months > 120 ||
    start + months - 1 > 9999 * 12 + 11
  )
    throw new Error("Invalid forecast horizon");
  const income = cents(monthlyIncome),
    expenses = cents(monthlyExpenses);
  if (income < 0n || expenses < 0n) throw new Error("Negative scenario input");
  const surplus = income - expenses;
  const pool = surplus > 0n ? surplus : 0n;
  const state = goals
    .map((g) => {
      const target = cents(g.target),
        saved = cents(g.saved),
        due = monthIndex(g.due_month);
      if (target <= 0n || saved < 0n || saved > target)
        throw new Error("Invalid goal state");
      return {
        ...g,
        targetCents: target,
        savedCents: saved,
        due,
        completed:
          saved === target ? "already funded" : (null as string | null),
        deadlineRemaining:
          due < start ? target - saved : (null as bigint | null),
      };
    })
    .sort((a, b) => a.due - b.due || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const timeline = [];
  for (let m = start; m < start + months; m++) {
    let available = pool;
    for (const g of state) {
      const remaining = g.targetCents - g.savedCents;
      const allocation = available < remaining ? available : remaining;
      available -= allocation;
      g.savedCents += allocation;
      if (g.savedCents === g.targetCents && !g.completed)
        g.completed = monthName(m);
      if (g.due === m) g.deadlineRemaining = g.targetCents - g.savedCents;
    }
    timeline.push({
      month: monthName(m),
      allocated: decimal(pool - available),
      unallocated: decimal(available),
      shortfall: decimal(surplus < 0n ? -surplus : 0n),
    });
  }
  return {
    monthlySurplus: decimal(surplus),
    goals: state.map((g) => ({
      id: g.id,
      name: g.name,
      dueMonth: g.due_month,
      target: g.target,
      saved: g.saved,
      projected: decimal(g.savedCents),
      completionMonth: g.completed,
      deadlineShortfall:
        g.deadlineRemaining === null ? null : decimal(g.deadlineRemaining),
    })),
    timeline,
  };
}
