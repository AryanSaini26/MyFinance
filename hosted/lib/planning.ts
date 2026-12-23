import { cents, decimal, type GoalInput } from "./goal-plan";
import { solveWealth, type WealthInput } from "./wealth-plan";
import { date } from "./validation";
const pos = (n: number) => Math.max(0, n);
const round = (n: number) => Math.round(n * 100) / 100;
const bracket = (n: number, cuts: number[], rates: number[]) =>
  rates.reduce(
    (total, rate, i) =>
      total + rate * pos(Math.min(cuts[i] ?? Infinity, n) - (cuts[i - 1] ?? 0)),
    0,
  );
// T4127, 122nd edition. Annualized planning model for a single Ontario job.
export function ontario(gross: number, deductions = 0) {
  if (
    !Number.isFinite(gross + deductions) ||
    gross < 0 ||
    deductions < 0 ||
    deductions > gross
  )
    throw Error("Invalid employment income or deduction");
  const earnings = pos(Math.min(74600, gross) - 3500);
  const cppBase = round(0.0495 * earnings),
    enhanced = round(0.01 * earnings),
    cpp2 = round(0.04 * pos(Math.min(gross, 85000) - 74600));
  const cpp = round(cppBase + enhanced + cpp2),
    ei = round(0.0163 * Math.min(68900, gross)),
    taxable = pos(gross - enhanced - cpp2 - deductions);
  const bpa =
    16452 - 1623 * Math.min(1, pos(taxable - 181440) / (258482 - 181440));
  const federal = round(
    pos(
      bracket(
        taxable,
        [58523, 117045, 181440, 258482],
        [0.14, 0.205, 0.26, 0.29, 0.33],
      ) -
        0.14 * (bpa + cppBase + ei + Math.min(1501, gross)),
    ),
  );
  const on = pos(
    bracket(
      taxable,
      [53891, 107785, 150000, 220000],
      [0.0505, 0.0915, 0.1116, 0.1216, 0.1316],
    ) -
      0.0505 * (12989 + cppBase + ei),
  );
  const surtax = round(0.2 * pos(on - 5818) + 0.36 * pos(on - 7446));
  const health = round(
    [
      [20000, 300, 0.06],
      [36000, 150, 0.06],
      [48000, 150, 0.25],
      [72000, 150, 0.25],
      [200000, 150, 0.25],
    ].reduce(
      (s, [cut, cap, rate]) => s + Math.min(cap, pos(taxable - cut) * rate),
      0,
    ),
  );
  const provincial = round(pos(on + surtax - pos(600 - on - surtax)) + health);
  return {
    gross,
    taxable,
    cpp,
    cpp2,
    ei,
    federal,
    provincial,
    surtax,
    health,
    net: round(gross - cpp - ei - federal - provincial),
  };
}
export function deductionBenefit(gross: number, deduction: number) {
  return round(ontario(gross, deduction).net - ontario(gross).net);
}
export function minimumSalary(net: number) {
  let lo = 0,
    hi = 10000000;
  if (ontario(hi).net < net) return null;
  while (lo < hi) {
    const mid = Math.floor((hi + lo) / 2);
    if (ontario(mid).net >= net) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}
export function alternatives(p: WealthInput, goals: GoalInput[]) {
  // Scan full years because new obligations and inflation can change feasibility.
  let earliest: string | null = null;
  for (
    let years = Number(p.cost) ? Math.ceil(p.costMonth / 12) : 1;
    years <= Math.min(50, 9999 - Number(p.start.slice(0, 4)));
    years++
  ) {
    const result = solveWealth(
      { ...p, years, costMonth: Math.min(p.costMonth, years * 12) },
      goals,
    );
    if (cents(result.gap) <= 0n) {
      earliest = result.end;
      break;
    }
  }
  let low = -1n,
    high = (cents(p.takeHome) - cents(p.expenses)) * BigInt(p.costMonth);
  if (high > 99999999999999n) high = 99999999999999n;
  while (low < high) {
    const mid = (high + low + 1n) / 2n;
    if (cents(solveWealth({ ...p, cost: decimal(mid) }, goals).gap) <= 0n)
      low = mid;
    else high = mid - 1n;
  }
  return { earliest, maximum: low < 0n ? null : decimal(low) };
}
export function cashCalendar(
  start: string,
  opening: string,
  buffer: string,
  rows: string,
) {
  const first = Date.parse(date.parse(start) + "T00:00:00Z");
  const floor = cents(buffer);
  let balance = cents(opening),
    lowest = balance;
  const items = rows.trim()
    ? rows
        .trim()
        .split(/\r?\n/)
        .map((line, i) => {
          const [day, label, amount, repeat = "0", ...extra] = line
            .split(",")
            .map((s) => s.trim());
          if (
            !date.safeParse(day).success ||
            !label ||
            !amount ||
            extra.length ||
            !/^\d{1,3}$/.test(repeat)
          )
            throw Error("Check cash row " + (i + 1));
          return { day, label, amount: cents(amount), repeat: Number(repeat) };
        })
    : [];
  if (items.length > 200 || floor < 0n)
    throw Error("Use at most 200 rows and a nonnegative buffer");
  const events = items
    .flatMap((x) => {
      const offset = (Date.parse(x.day + "T00:00:00Z") - first) / 86400000;
      const out = [];
      for (
        let d =
          offset < 0 && x.repeat
            ? offset + Math.ceil(-offset / x.repeat) * x.repeat
            : offset;
        d >= 0 && d < 90;
        d += x.repeat || 90
      )
        out.push({
          ...x,
          day: new Date(first + d * 86400000).toISOString().slice(0, 10),
        });
      return out;
    })
    .sort((a, b) => a.day.localeCompare(b.day) || Number(a.amount - b.amount));
  const path = events.map((x) => {
    balance += x.amount;
    if (balance < lowest) lowest = balance;
    return {
      ...x,
      amount: decimal(x.amount),
      balance: decimal(balance),
      breach: balance < floor,
    };
  });
  return {
    path,
    closing: decimal(balance),
    minimum: decimal(lowest),
    free: decimal(lowest - floor),
    first: cents(opening) < floor ? start : path.find((x) => x.breach)?.day,
  };
}
// Run in small indexed batches. Same path index and seed always generate the same shocks.
export type RiskInput = {
  start: number;
  monthly: number;
  due: number[];
  annual: number;
  sigma: number;
  crash: number;
  at: number;
  gap: number;
  rent: number;
  seed: number;
  extra: number;
  lostIncome?: number;
  bonus?: number;
  bonusMonth?: number;
  delay?: number;
  fxLoss?: number;
};
export function simulate(p: RiskInput, offset: number, count: number) {
  const n = p.due.length;
  function deposits(extra: number, stressed: boolean) {
    let reserve = 0;
    const dep = Array<number>(n);
    for (let i = n - 1; i >= 0; i--) {
      const cash =
        p.monthly +
        extra -
        p.due[i] -
        (stressed
          ? p.rent + (i < p.gap ? (p.lostIncome ?? Math.max(0, p.monthly)) : 0)
          : 0) +
        (i === (p.bonusMonth ?? 0) + (stressed ? (p.delay ?? 0) : 0)
          ? (p.bonus ?? 0)
          : 0);
      dep[i] = Math.max(0, cash - reserve);
      reserve = Math.max(0, reserve - cash);
    }
    return { dep, reserve };
  }
  const base = deposits(0, false),
    stress = deposits(p.extra, true);
  const paths = [] as [number, number][];
  const sigma = p.sigma / Math.sqrt(12),
    drift = Math.log1p(p.annual) / 12 - (sigma * sigma) / 2;
  for (let j = offset; j < offset + count; j++) {
    let state = (p.seed + Math.imul(j + 1, 0x9e3779b9)) >>> 0;
    function u() {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return (state + 0.5) / 4294967296;
    }
    let a = p.start,
      b = a;
    for (let i = 0; i < n; i++) {
      const r = Math.exp(
        drift +
          sigma * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()),
      );
      a = a * r + base.dep[i];
      b =
        b * r * (i === p.at ? (1 - p.crash) * (1 - (p.fxLoss ?? 0)) : 1) +
        stress.dep[i];
    }
    paths.push([a, b]);
  }
  return { paths, baseReserve: base.reserve, stressReserve: stress.reserve };
}

// Additional whole dollars per month under the selected shock but with
// volatility removed. This must cover all deadlines without opening cash.
export function recovery(input: RiskInput, target: number) {
  function meets(extra: number) {
    const attempt = simulate({ ...input, sigma: 0, extra }, 0, 1);
    return (
      attempt.stressReserve < 0.005 && attempt.paths[0][1] + 0.005 >= target
    );
  }
  let low = 0,
    high = 100000;
  if (!meets(high)) return null;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (meets(mid)) high = mid;
    else low = mid + 1;
  }
  return low;
}

export function cashStress(p: RiskInput) {
  let running = 0,
    peak = 0,
    drawdown = 0,
    first: number | null = null;
  for (let i = 0; i < p.due.length; i++) {
    running +=
      p.monthly +
      p.extra -
      p.due[i] -
      p.rent -
      (i < p.gap ? (p.lostIncome ?? Math.max(p.monthly, 0)) : 0) +
      (i === (p.bonusMonth ?? 0) + (p.delay ?? 0) ? (p.bonus ?? 0) : 0);
    if (first === null && running < -0.005) first = i + 1;
    peak = Math.max(peak, running);
    drawdown = Math.max(drawdown, peak - running);
  }
  return { first, drawdown };
}

// Scan annual horizons. A later obligation can make a previously feasible plan fail.
export function recoveryHorizon(
  p: WealthInput,
  goals: GoalInput[],
  shock: RiskInput,
) {
  const index = (d: string) =>
    Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const due = Array<number>(600).fill(0);
  due[p.costMonth - 1] = Number(p.cost);
  for (const g of p.includeGoals ? goals : []) {
    const i = Math.max(0, index(g.due_month) - index(p.start));
    if (i < 600)
      due[i] += Math.max(0, Number(cents(g.target) - cents(g.saved)) / 100);
  }
  for (let y = p.years; y <= 50; y++) {
    const horizon = simulate(
      { ...shock, due: due.slice(0, y * 12), sigma: 0 },
      0,
      1,
    );
    const base = 10000n ** BigInt(y);
    const target =
      Number(
        (cents(p.target) * BigInt(10000 + p.inflationBps) ** BigInt(y) +
          base / 2n) /
          base,
      ) / 100;
    if (horizon.stressReserve < 0.005 && horizon.paths[0][1] + 0.005 >= target)
      return y;
  }
  return null;
}

// Separate year-end sensitivity. Never changes the payroll estimate or old saved plans.
export function creditScenario(
  gross: number,
  tuition: number,
  lift: boolean,
  family: number,
  withheld: number,
) {
  if (
    [gross, tuition, family, withheld].some((x) => !Number.isFinite(x) || x < 0)
  )
    throw Error("Check amounts");
  const base = ontario(gross);
  const individual = base.taxable;
  const reduction =
    0.05 * Math.max(0, individual - 32500, family + individual - 65000);
  const lowIncome = lift
    ? round(
        Math.max(
          0,
          Math.min(
            base.provincial - base.health,
            Math.min(875, 0.0505 * gross) - reduction,
          ),
        ),
      )
    : 0;
  const tuitionSaving = round(Math.min(base.federal, 0.14 * tuition));
  const incomeTax = round(
    base.federal + base.provincial - lowIncome - tuitionSaving,
  );
  return {
    individual,
    lowIncome,
    tuitionSaving,
    incomeTax,
    net: round(base.net + lowIncome + tuitionSaving),
    balance: round(withheld - incomeTax),
  };
}
