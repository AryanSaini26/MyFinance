"use client";
import { useState, useEffect } from "react";
import {
  cashCalendar,
  ontario,
  minimumSalary,
  simulate,
  recovery,
  type RiskInput,
} from "@/lib/planning";
import type { WealthInput, WealthResult } from "@/lib/wealth-plan";
import {
  Field,
  Grid,
  Metrics,
  Plot,
  attempt,
  fmt,
  pct,
  download,
} from "./instruments";
type Model = { p: WealthInput; r: WealthResult };
export function Calendar({ p }: { p: WealthInput }) {
  const [start, day] = useState(p.start + "-01"),
    [opening, balance] = useState(1400),
    [buffer, floor] = useState(500);
  const [text, set] = useState(
    p.start +
      "-01,Rent,-1800,30\n" +
      p.start +
      "-03,Deposit,-400,0\n" +
      p.start +
      "-07,Pay,2200,14\n" +
      p.start +
      "-09,Groceries,-120,7",
  );
  const result = attempt(() =>
    cashCalendar(start, opening.toFixed(2), buffer.toFixed(2), text),
  );
  const a = result.ok ? result.data : null;
  return (
    <>
      <h2>90-day cash calendar</h2>
      <p>
        Independent cash scenario · Replace the sample with a confirmed opening
        balance and schedule. Debits post first on the same day.
      </p>
      <div className="mx-split">
        <div className="mx-panel">
          <label>
            First day
            <input
              type="date"
              value={start}
              onChange={(e) => day(e.target.value)}
            />
          </label>
          <div className="mx-fields">
            <Field
              label="Opening cash"
              value={opening}
              set={balance}
              min={-1000000}
            />
            <Field label="Keep in reserve" value={buffer} set={floor} />
          </div>
          <label>
            Scheduled payments
            <textarea
              value={text}
              onChange={(e) => set(e.target.value)}
              rows={8}
            />
          </label>
          <p>
            Enter date, description, signed amount and days between repeats. Use
            0 for one-time events. A 30-day interval can drift from calendar
            months.
          </p>
        </div>
        <div className="mx-panel">
          {a ? (
            <>
              <Metrics
                rows={[
                  ["Lowest cash", fmt(a.minimum)],
                  [
                    Number(a.free) < 0 ? "Extra cash needed" : "Above buffer",
                    fmt(Math.abs(Number(a.free))),
                  ],
                  ["First breach", a.first ?? "None"],
                ]}
              />
              <Plot
                labels={[start, ...a.path.map((x) => x.day)]}
                series={[
                  {
                    name: "Cash",
                    values: [opening, ...a.path.map((x) => Number(x.balance))],
                  },
                  {
                    name: "Reserve",
                    values: Array(a.path.length + 1).fill(buffer),
                  },
                ]}
              />
              <p>
                {a.first
                  ? "An earlier debit can make the plan fail even if the period ends in surplus."
                  : "Scheduled payments stay above the requested buffer."}{" "}
                Closing cash {fmt(a.closing)}.
              </p>
              <button
                onClick={() =>
                  download("cash-calendar.json", {
                    start,
                    opening,
                    buffer,
                    text,
                    ...a,
                  })
                }
              >
                Export calendar
              </button>
            </>
          ) : (
            <p role="alert">{!result.ok && result.message}</p>
          )}
        </div>
      </div>
      {a && (
        <Grid
          head={["Day", "Event", "Change", "Balance", "Reserve"]}
          rows={a.path.map((x) => [
            x.day,
            x.label,
            fmt(x.amount),
            fmt(x.balance),
            x.breach ? <em>Below</em> : "Covered",
          ])}
        />
      )}
    </>
  );
}
const initial = {
  salary: 105000,
  bonus: 8000,
  move: 2500,
  rent: 1950,
  benefits: 140,
  gap: 0,
};
type Offer = typeof initial;
function OfferCard({
  title,
  v,
  set,
  apply,
  base,
  need,
}: {
  title: string;
  v: Offer;
  set: (v: Offer) => void;
  apply: (income: string, expenses: string) => void;
  base: number;
  need: number;
}) {
  const field = (key: keyof Offer, label: string, max = 10000000) => (
    <Field
      label={label}
      value={v[key]}
      set={(n) => set({ ...v, [key]: n })}
      max={max}
      step={1}
    />
  );
  const tax = ontario(v.salary),
    fixed = v.rent + base + v.benefits,
    monthly = tax.net / 12;
  const viable = minimumSalary(12 * (need + fixed));
  return (
    <div className="mx-panel">
      <h3>{title}</h3>
      <Metrics
        rows={[
          ["Monthly net", fmt(monthly)],
          ["Investable / mo", fmt(monthly - fixed)],
          ["Salary needed", viable === null ? "> $10M" : fmt(viable)],
        ]}
      />
      <div className="mx-fields">
        {field("salary", "Base salary")}
        {field("bonus", "Possible bonus")}
        {field("rent", "Monthly rent")}
        {field("benefits", "Monthly benefits cost")}
        {field("move", "Moving cost")}
        {field("gap", "Months without pay", 11)}
      </div>
      <Grid
        head={["Annual model", "Amount"]}
        rows={[
          ["Federal", fmt(tax.federal)],
          ["Ontario incl. health & surtax", fmt(tax.provincial)],
          ["CPP incl. CPP2", fmt(tax.cpp)],
          ["EI", fmt(tax.ei)],
          [
            "Salary only after expenses & move",
            fmt(tax.net - fixed * 12 - v.move),
          ],
          [
            "With full bonus",
            fmt(ontario(v.salary + v.bonus).net - fixed * 12 - v.move),
          ],
          [
            "Delayed start, no bonus",
            fmt(
              ontario((v.salary * (12 - v.gap)) / 12).net - fixed * 12 - v.move,
            ),
          ],
        ]}
      />
      <button
        className="mx-go"
        onClick={() => apply(monthly.toFixed(2), fixed.toFixed(2))}
      >
        Use {title} recurring budget
      </button>
    </div>
  );
}
export function Offers({
  p,
  r,
  apply,
}: Model & { apply: (income: string, expenses: string) => void }) {
  const [a, A] = useState(initial),
    [b, B] = useState({
      ...initial,
      salary: 125000,
      rent: 2700,
      move: 6000,
      gap: 1,
    }),
    [base, spend] = useState(1500);
  const [rrsp, R] = useState(0),
    [fhsa, F] = useState(0),
    [tfsa, T] = useState(0),
    [verified, check] = useState(false),
    [withdraw, W] = useState(25);
  const diff =
    ontario(b.salary).net -
    ontario(a.salary).net -
    12 * (b.rent + b.benefits - a.rent - a.benefits) -
    b.move +
    a.move;
  if (p.currency !== "CAD")
    return <p>Switch to CAD to model Ontario employment.</p>;
  const saved =
    verified && rrsp + fhsa <= a.salary
      ? ontario(a.salary).net - ontario(a.salary, rrsp + fhsa).net
      : null;
  return (
    <>
      <h2>Which offer funds the plan?</h2>
      <p>
        Ontario · 2026 rules held constant · Single employee with basic credits,
        full CPP and EI coverage. Annual estimate only. Excludes benefits
        credits, tuition, other income and payroll timing.
      </p>
      <div className="mx-panel mx-row">
        <Field label="Other spending / month" value={base} set={spend} />
        <div>
          <small>Offer B minus A · first year without bonus or delay</small>
          <h3>{fmt(diff)}</h3>
        </div>
        <a
          href="https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4032-payroll-deductions-tables-previous-years/t4032on-jan-2026/t4032on-january-general-information.html"
          target="_blank"
          rel="noreferrer"
        >
          CRA assumptions ↗
        </a>
      </div>
      <div className="mx-pair">
        <OfferCard
          title="Offer A"
          v={a}
          set={A}
          base={base}
          apply={apply}
          need={Number(r.required)}
        />
        <OfferCard
          title="Offer B"
          v={b}
          set={B}
          base={base}
          apply={apply}
          need={Number(r.required)}
        />
      </div>
      <p>
        Salary needed uses the plan’s {fmt(r.required)} monthly savings target.
        Applying an offer replaces monthly take-home and spending. Add moving
        costs separately in the plan.
      </p>
      <div className="mx-panel">
        <h3>Registered accounts · Offer A</h3>
        <p>
          Model contributions with immediate deductions and a qualifying FHSA
          home withdrawal. No growth assumed. Enter only amounts you have
          verified against personal room and eligibility.
        </p>
        <div className="mx-fields">
          <Field label="RRSP deduction" value={rrsp} set={R} />
          <Field label="FHSA deduction" value={fhsa} set={F} />
          <Field label="TFSA deposit" value={tfsa} set={T} />
          <Field
            label="Assumed RRSP exit tax %"
            value={withdraw}
            set={W}
            max={100}
          />
        </div>
        <label>
          <input
            type="checkbox"
            checked={verified}
            onChange={(e) => check(e.target.checked)}
          />{" "}
          I checked eligibility, room and deductible amounts
        </label>
        {saved !== null ? (
          <Metrics
            rows={[
              ["Estimated tax reduction", fmt(saved)],
              ["Net cash cost", fmt(rrsp + fhsa + tfsa - saved)],
              [
                "After assumed withdrawal tax",
                fmt(rrsp * (1 - withdraw / 100) + tfsa + fhsa),
              ],
            ]}
          />
        ) : (
          <p>Verify inputs first. Deductions must fit salary.</p>
        )}
        <a
          href="https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/first-home-savings-account.html"
          target="_blank"
          rel="noreferrer"
        >
          Review CRA account rules ↗
        </a>
      </div>
    </>
  );
}
function runBatches(
  p: RiskInput,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  return new Promise<ReturnType<typeof simulate>>((resolve, reject) => {
    let cursor = 0,
      done = 0,
      closed = false;
    const slots = Array<[number, number]>(2000);
    const workers: Worker[] = [];
    const stop = () => {
      closed = true;
      workers.forEach((w) => w.terminate());
    };
    signal.addEventListener(
      "abort",
      () => {
        stop();
        reject(Error("Cancelled"));
      },
      { once: true },
    );
    const complete = (
      offset: number,
      batch: ReturnType<typeof simulate>,
      worker?: Worker,
    ) => {
      if (closed) return;
      batch.paths.forEach((x, i) => (slots[offset + i] = x));
      done += batch.paths.length;
      progress(done);
      if (done === 2000) {
        stop();
        resolve({ ...batch, paths: slots });
      } else next(worker);
    };
    function next(worker?: Worker) {
      if (cursor >= 2000 || closed) return;
      const offset = cursor;
      cursor += 100;
      if (worker) {
        worker.onmessage = (e) => complete(offset, e.data, worker);
        worker.postMessage({ p, offset });
      } else
        setTimeout(() => {
          if (!closed) complete(offset, simulate(p, offset, 100));
        }, 0);
    }
    let url = "";
    try {
      url = URL.createObjectURL(
        new Blob(
          [
            "onmessage=e=>postMessage((" +
              simulate.toString() +
              ")(e.data.p,e.data.offset,100))",
          ],
          { type: "text/javascript" },
        ),
      );
      for (
        let i = 0;
        i < Math.min(4, navigator.hardwareConcurrency || 2);
        i++
      ) {
        const w = new Worker(url);
        workers.push(w);
        w.onerror = (e) => {
          e.preventDefault();
          if (closed || !workers.length) return;
          workers.splice(0).forEach((x) => x.terminate());
          cursor = done = 0;
          next();
        };
      }
      workers.forEach(next);
    } catch {
      workers.splice(0).forEach((w) => w.terminate());
      next();
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  });
}
export function Risk({ p, r }: Model) {
  const [v, set] = useState({
    sigma: 16,
    crash: 30,
    at: Math.max(1, p.years * 12 - 12),
    gap: 0,
    rent: 0,
    seed: 42,
    extra: 250,
  });
  const [job, start] = useState<AbortController | null>(null),
    [progress, tick] = useState(0);
  const [out, finish] = useState<ReturnType<typeof simulate> | null>(null);
  useEffect(() => () => job?.abort(), [job]);
  const field = (k: keyof typeof v, label: string, min = 0, max = 100000) => (
    <Field
      label={label}
      value={v[k]}
      min={min}
      max={max}
      step={1}
      set={(n) => {
        finish(null);
        set({ ...v, [k]: n });
      }}
    />
  );
  const month = (x: string) => Number(x.slice(0, 4)) * 12 + Number(x.slice(5));
  const due = Array<number>(p.years * 12).fill(0);
  due[p.costMonth - 1] += Number(p.cost);
  for (const g of r.included)
    due[Math.max(0, month(g.due) - month(p.start))] += Number(g.remaining);
  const input: RiskInput = {
    start: Number(p.invested),
    monthly: Number(p.takeHome) - Number(p.expenses),
    due,
    annual: p.returnBps / 10000,
    sigma: v.sigma / 100,
    crash: v.crash / 100,
    at: v.at - 1,
    gap: v.gap,
    rent: v.rent,
    extra: v.extra,
    seed: v.seed,
  };
  const saving = recovery(input, Number(r.target));
  const run = async () => {
    const controller = new AbortController();
    start(controller);
    finish(null);
    tick(0);
    try {
      finish(await runBatches(input, controller.signal, tick));
    } catch {
      finish(null);
    } finally {
      start(null);
    }
  };
  const summary = (i: 0 | 1, reserve: number) => {
    const values = out!.paths.map((x) => x[i]).sort((a, b) => a - b);
    return [
      i === 0 ? "Base" : "Shock",
      reserve > 0.005 ? (
        <em>Cash gap</em>
      ) : (
        pct(values.filter((x) => x >= Number(r.target)).length / values.length)
      ),
      fmt(reserve),
      ...[0.1, 0.5, 0.9].map((f) => fmt(values[Math.floor(f * values.length)])),
    ];
  };
  return (
    <>
      <h2>Stress test</h2>
      <p>
        2,000 paired paths · Same return shocks for both runs · Budget{" "}
        {fmt(input.monthly)} per month · Target {fmt(r.target)}
      </p>
      <div className="mx-panel">
        <fieldset disabled={!!job} className="mx-fields">
          {field("sigma", "Annual volatility %", 0, 60)}
          {field("crash", "One-time fall %", 0, 100)}
          {field("at", "Shock month", 1, due.length)}
          {field("gap", "Months of paused saving", 0, due.length)}
          {field("rent", "Extra monthly rent")}
          {field("extra", "Recovery saving / mo")}
          {field("seed", "Random seed", 0, 9999999)}
        </fieldset>
        <div className="mx-row">
          <button
            className="mx-go"
            onClick={() => (job ? job.abort() : void run())}
          >
            {job ? "Cancel run" : "Run simulation"}
          </button>
          {saving !== null && (
            <button
              disabled={!!job}
              onClick={() => {
                finish(null);
                set({ ...v, extra: saving });
              }}
            >
              Try {fmt(saving)}/mo recovery
            </button>
          )}
          {job && <progress max={2000} value={progress} />}
        </div>
        <p>
          {saving === null
            ? "Recovery needs more than $100,000 extra per month."
            : "At a fixed return, " +
              fmt(saving) +
              " extra per month covers the shock and deadlines without opening cash."}{" "}
          Run the simulation to see the effect of volatility.
        </p>
        <p>
          Monthly independent lognormal returns with the plan’s annual expected
          net growth. The shock case pauses positive savings at the start,
          applies rent and recovery adjustments every month, and includes a
          one-time fall before that month’s deposit.
        </p>
      </div>
      {out && (
        <div className="mx-panel">
          <h3>Terminal outcomes</h3>
          <p>
            Distribution of terminal balances, from the lowest 5% to the highest
            5%. The chart compares ranks across paths.
          </p>
          <Plot
            labels={Array.from(
              { length: 19 },
              (_, i) => (i + 1) * 5 + "th percentile",
            )}
            series={["Base", "Shock"].map((name, i) => {
              const values = out.paths.map((x) => x[i]).sort((a, b) => a - b);
              return {
                name,
                values: Array.from(
                  { length: 19 },
                  (_, j) => values[(j + 1) * 100],
                ),
              };
            })}
          />
          <Grid
            head={[
              "Path",
              "Met target",
              "Opening cash needed",
              "10th percentile",
              "Median",
              "90th percentile",
            ]}
            rows={[summary(0, out.baseReserve), summary(1, out.stressReserve)]}
          />
          <p>
            Cash gaps require external funding before the illustrated balances
            are feasible. Frequencies describe this model only. They are
            sensitive to assumed returns and volatility.
          </p>
          <button
            onClick={() =>
              download("stress.json", { input, target: r.target, ...out })
            }
          >
            Export paths
          </button>
        </div>
      )}
    </>
  );
}
