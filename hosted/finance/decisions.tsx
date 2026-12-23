"use client";
import { Credits } from "./credits";
import { api } from "@/lib/client-api";
import { useState, useEffect } from "react";
import {
  ontario,
  deductionBenefit,
  minimumSalary,
  simulate,
  recovery,
  recoveryHorizon,
  cashStress,
  type RiskInput,
} from "@/lib/planning";
import type { WealthInput, WealthResult } from "@/lib/wealth-plan";
import { Field, Grid, Metrics, Plot, fmt, pct, download } from "./instruments";
type Model = { p: WealthInput; r: WealthResult };
const initial = {
  salary: 105000,
  sign: 0,
  equity: 0,
  periods: 26,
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
        {field("rent", "Monthly rent")}
        {field("benefits", "Monthly benefits cost")}
        {field("move", "Moving cost")}
      </div>
      <details>
        <summary>Bonus, equity and pay schedule</summary>
        <div className="mx-fields">
          {field("bonus", "Possible bonus")}
          {field("sign", "Guaranteed signing cash")}
          {field("equity", "Unvested equity · excluded")}
          <label>
            Pay schedule
            <select
              value={v.periods}
              onChange={(e) => set({ ...v, periods: Number(e.target.value) })}
            >
              {[12, 24, 26, 52].map((n, i) => (
                <option key={n} value={n}>
                  {["Monthly", "Twice a month", "Biweekly", "Weekly"][i]}
                </option>
              ))}
            </select>
          </label>

          {field("gap", "Months without pay", 11)}
        </div>
      </details>
      <details>
        <summary>Tax and first-year breakdown</summary>
        <Grid
          head={["Annual model", "Amount"]}
          rows={[
            ["Average net per pay", fmt(tax.net / v.periods)],
            [
              "Signing cash after estimated tax",
              fmt(ontario(v.salary + v.sign).net - tax.net),
            ],
            ["Federal", fmt(tax.federal)],
            ["Ontario incl. health & surtax", fmt(tax.provincial)],
            ["CPP incl. CPP2", fmt(tax.cpp)],
            ["EI", fmt(tax.ei)],
            [
              "Salary only after expenses & move",
              fmt(tax.net - fixed * 12 - v.move),
            ],
            [
              "With signing cash and bonus",
              fmt(
                ontario(v.salary + v.sign + v.bonus).net - fixed * 12 - v.move,
              ),
            ],
            [
              "Delayed start, no bonus",
              fmt(
                ontario((v.salary * (12 - v.gap)) / 12).net -
                  fixed * 12 -
                  v.move,
              ),
            ],
          ]}
        />
      </details>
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
  const [delay, D] = useState(0),
    [years, Y] = useState(10),
    [growth, G] = useState(4),
    [exit, Q] = useState(true),
    [reuse, U] = useState(true);
  const [rrsp, R] = useState(0),
    [fhsa, F] = useState(0),
    [tfsa, T] = useState(0),
    [verified, check] = useState(false),
    [withdraw, W] = useState(25);
  const diff =
    ontario(b.salary + b.sign).net -
    ontario(a.salary + a.sign).net -
    12 * (b.rent + b.benefits - a.rent - a.benefits) -
    b.move +
    a.move;
  if (p.currency !== "CAD")
    return <p>Switch to CAD to model Ontario employment.</p>;
  const saved =
    verified && rrsp + fhsa <= a.salary
      ? deductionBenefit(a.salary, rrsp + fhsa)
      : null;
  return (
    <>
      <h2>Which offer funds the plan?</h2>
      <p>
        Ontario · 2026 estimates · Salary and signing cash, excluding bonuses
        and delayed starts.
      </p>
      <details>
        <summary>Tax assumptions and exclusions</summary>
        <p>
          Ontario · 2026 rules held constant · Single employee with basic
          credits, full CPP and EI coverage. Annual estimate only. Excludes
          credits including LIFT, tuition and other income. Net per pay is an
          annual average. Actual withholding varies. Signing cash counts only in
          the first-year comparison.
        </p>
      </details>
      <div className="mx-panel mx-row">
        <Field label="Other spending / month" value={base} set={spend} />
        <div>
          <small>First year after expenses</small>
          <h3>
            {Math.abs(diff) < 0.005
              ? "Equal first-year cash flow"
              : (diff > 0 ? "Offer B" : "Offer A") +
                " leaves " +
                fmt(Math.abs(diff)) +
                " more"}
          </h3>
        </div>
        <a
          href="https://www.canada.ca/en/revenue-agency/services/forms-publications/payroll/t4032-payroll-deductions-tables-previous-years/t4032on-jan-2026/t4032on-january-general-information.html"
          target="_blank"
          rel="noreferrer"
        >
          CRA assumptions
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
      <Credits gross={a.salary} />
      <div className="mx-panel">
        <h3>Registered accounts · Offer A</h3>
        <p>
          Model contributions and future withdrawals. Enter only amounts you
          have verified against personal room and eligibility.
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
        <div className="mx-fields">
          <Field
            label="Years invested"
            value={years}
            set={Y}
            min={1}
            max={50}
            step={1}
          />
          <Field
            label="Assumed net return %"
            value={growth}
            set={G}
            min={-10}
            max={15}
          />
          <Field
            label="Deduction delay · years"
            value={delay}
            set={D}
            max={50}
            step={1}
          />
        </div>
        <label>
          <input
            type="checkbox"
            checked={exit}
            onChange={(e) => Q(e.target.checked)}
          />{" "}
          Qualifying FHSA withdrawal
        </label>
        <label>
          <input
            type="checkbox"
            checked={reuse}
            onChange={(e) => U(e.target.checked)}
          />{" "}
          Reinvest estimated tax reduction
        </label>
        <p>
          Assumes the same tax situation when claimed, reinvestment at the
          stated net rate and the exit tax above on any nonqualifying FHSA
          withdrawal. Room and timing require independent verification. This
          model does not forecast eligibility.
        </p>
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
              ["Reduction within horizon", fmt(delay <= years ? saved : 0)],
              [
                reuse
                  ? "Net outlay with reinvestment"
                  : "Outlay after tax benefit",
                fmt(
                  rrsp + fhsa + tfsa - (!reuse && delay <= years ? saved : 0),
                ),
              ],
              ["Cash cost today", fmt(rrsp + fhsa + tfsa)],
              [
                "After assumed withdrawal tax",
                fmt(
                  (rrsp * (1 - withdraw / 100) +
                    tfsa +
                    fhsa * (exit ? 1 : 1 - withdraw / 100)) *
                    (1 + growth / 100) ** years +
                    (reuse && delay <= years
                      ? saved * (1 + growth / 100) ** (years - delay)
                      : 0),
                ),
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
          Review CRA account rules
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
export function Risk({
  p,
  r,
  remote,
  goals,
}: Model & { remote: boolean; goals: import("@/lib/goal-plan").GoalInput[] }) {
  const [server, enable] = useState(false),
    [status, info] = useState("");
  const [v, set] = useState({
    sigma: 16,
    crash: 30,
    at: Math.max(1, p.years * 12 - 12),
    gap: 0,
    rent: 0,
    seed: 42,
    extra: 250,
    loss: 0,
    foreign: 0,
    bonus: 0,
    payMonth: Math.min(12, p.years * 12),
    delay: 0,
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
    lostIncome: Number(p.takeHome),
    fxLoss: (v.loss * v.foreign) / 10000,
    bonus: v.bonus,
    bonusMonth: v.payMonth - 1,
    delay: v.delay,
    rent: v.rent,
    extra: v.extra,
    seed: v.seed,
  };
  const liquidity = cashStress(input);
  const horizon = recoveryHorizon(p, goals, input);
  const saving = recovery(input, Number(r.target));
  const run = async () => {
    const controller = new AbortController();
    start(controller);
    finish(null);
    tick(0);
    try {
      info("");
      if (server) {
        for (let i = 0; i < 8; i++) {
          const chunk = await api<
            ReturnType<typeof simulate> & { resumed: number }
          >("goals/risk", "POST", input, controller.signal);
          if (!i)
            info(
              chunk.resumed
                ? "Resumed from " + chunk.resumed + " saved paths."
                : "Started a new checkpoint.",
            );
          tick(chunk.paths.length);
          if (chunk.paths.length === 2000) {
            finish(chunk);
            return;
          }
        }
        throw Error("Run changed elsewhere. Resume again.");
      } else finish(await runBatches(input, controller.signal, tick));
    } catch (e) {
      info(
        controller.signal.aborted
          ? "Run cancelled."
          : e instanceof Error
            ? e.message
            : "Run failed",
      );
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
      <h2>How much disruption can you absorb?</h2>
      <p>
        2,000 paired paths · Same return shocks for both runs · Budget{" "}
        {fmt(input.monthly)} per month · Target {fmt(r.target)}
      </p>
      <div className="mx-panel">
        <fieldset disabled={!!job} className="mx-fields">
          {field("sigma", "Annual volatility %", 0, 60)}
          {field("crash", "One-time fall %", 0, 100)}
          {field("at", "Shock month", 1, due.length)}
          {field("gap", "Months without income", 0, due.length)}
          {field("rent", "Extra monthly rent")}
          {field("extra", "Recovery saving / mo")}
        </fieldset>
        <details>
          <summary>Currency, bonus timing and repeatability</summary>
          <fieldset disabled={!!job} className="mx-fields">
            {field("foreign", "Unhedged assets %", 0, 100)}
            {field("loss", "FX decline %", 0, 100)}
            {field("bonus", "After-tax bonus")}
            {field("payMonth", "Expected month", 1, due.length)}
            {field("delay", "Bonus delay · months", 0, due.length)}
            {field("seed", "Random seed", 0, 9999999)}
          </fieldset>
        </details>
        {remote && (
          <div className="mx-row">
            <label>
              <input
                type="checkbox"
                disabled={!!job}
                checked={server}
                onChange={(e) => {
                  enable(e.target.checked);
                  finish(null);
                  info("");
                }}
              />{" "}
              Use the hosted simulation service and save a checkpoint
            </label>
            {server && (
              <button
                disabled={!!job}
                onClick={async () => {
                  try {
                    await api("goals/risk", "DELETE");
                    info("Checkpoint cleared.");
                  } catch {
                    info("Unable to clear checkpoint.");
                  }
                }}
              >
                Clear checkpoint
              </button>
            )}
          </div>
        )}
        <div className="mx-panel">
          <small>TIME TO RECOVER · FIXED RETURN</small>
          <h3>
            {horizon === null
              ? "No recovery through year 50"
              : horizon === p.years
                ? "On track at this deadline"
                : "Extend by " + (horizon - p.years) + " years"}
          </h3>
          <p>
            With {fmt(input.extra)} extra per month, this checks annual
            deadlines from year {p.years} onward. It includes later goals as
            they come due and inflates the target. The selected shock occurs
            once. Market volatility is off.
          </p>
        </div>
        {status && <p role="status">{status}</p>}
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
          net growth. The shock case removes income but keeps expenses at the
          start, applies rent and recovery adjustments every month, and includes
          a one-time fall before that month’s deposit. Currency exposure is
          shocked after the market fall. The base case receives the bonus on
          time. A delayed bonus beyond the plan is excluded.
        </p>
      </div>
      {out && (
        <div className="mx-panel">
          <h3>Terminal outcomes</h3>
          <Metrics
            rows={[
              ["First missed month", liquidity.first ?? "None"],
              ["Maximum cash drawdown", fmt(liquidity.drawdown)],
              [
                "Median terminal shortfall",
                fmt(
                  Math.max(
                    0,
                    Number(r.target) -
                      out.paths.map((x) => x[1]).sort((a, b) => a - b)[1000],
                  ),
                ),
              ],
            ]}
          />
          <p>
            Cash drawdown measures the largest peak-to-trough decline in
            cumulative cash before investing any surplus.
          </p>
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
