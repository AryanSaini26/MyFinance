"use client";
import { InvestmentTax } from "./investment-tax";
import { useEffect, useRef, useState, useMemo } from "react";
import {
  review,
  room,
  intent,
  classify,
  amount,
  type Topic,
} from "@/lib/review";
import { decimal, cents, type GoalInput } from "@/lib/goal-plan";
import type { WealthInput } from "@/lib/wealth-plan";
import type { statement } from "@/lib/statement";
import { attempt, fmt } from "./instruments";
const money = (v: bigint) => fmt(decimal(v));
const plans = ["TFSA", "RRSP", "FHSA"] as const;
const links = [
  "https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account/contributing/calculate-room.html",
  "https://www.canada.ca/en/services/taxes/income-tax/personal-income-tax/after-you-file/noa-nor.html",
  "https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/first-home-savings-account/contributing-your-fhsa.html",
];
const notes = [
  "Use your verified January 1 room. Ordinary withdrawals in 2026 add room in 2027. Do not subtract withdrawals from contributions.",
  "Use available contribution room on your latest assessment, then count only deposits not already reflected. Your deduction limit can differ.",
  "Include direct transfers from RRSPs. Verify both annual participation room and remaining lifetime capacity before entering the lower amount.",
];
function field(label: string, v: string, set: (s: string) => void) {
  return (
    <label>
      {label}
      <input
        inputMode="decimal"
        value={v}
        onChange={(e) => set(e.target.value)}
        placeholder="0.00"
      />
    </label>
  );
}
type Props = {
  plan: WealthInput;
  source: string;
  goals: GoalInput[];
  go: (n: number) => void;
  apply: (p: Partial<WealthInput>) => void;
  observed: {
    month: string;
    income: string;
    expenses: string;
    count: number;
  }[];
  sheet: ReturnType<typeof statement> | null;
};
export default function Review({
  plan,
  goals,
  observed,
  sheet,
  go,
  apply,
  source,
}: Props) {
  const [annual, A] = useState("0"),
    [cut, C] = useState("0"),
    [account, B] = useState(0);
  const [entries, E] = useState(() => plans.map(() => ["", "0", "0", "0"]));
  const [question, Q] = useState(""),
    [chat, reply] = useState<{ q: string; topic: Topic }[]>([]),
    [busy, wait] = useState(false);
  const [ai, mode] = useState("Checking on-device AI"),
    session = useRef<
      (Parameters<typeof classify>[1] & { destroy(): void }) | null
    >(null),
    model = (
      globalThis as typeof globalThis & {
        LanguageModel?: {
          availability(): Promise<string>;
          create(): Promise<
            Parameters<typeof classify>[1] & { destroy(): void }
          >;
        };
      }
    ).LanguageModel;
  const result = useMemo(
    () => attempt(() => review(plan, goals, annual, cut)),
    [annual, cut, plan, goals],
  );
  const v = result.ok ? result.data : null;
  const [opening, used, next, transfer] = entries[account];
  const cap = attempt(() =>
    room(opening, used, next, account === 2 ? transfer : "0"),
  );
  const tax =
    plan.currency !== "CAD"
      ? "Switch to a CAD plan for Canadian contribution room."
      : !cap.ok
        ? "Enter verified room and deposits below to check " +
          plans[account] +
          "."
        : plans[account] +
          ": " +
          money(cap.data.left) +
          " available before the proposal. " +
          (cap.data.after < 0n
            ? money(-cap.data.after) + " over the entered room."
            : money(cap.data.after) + " remaining afterwards.");
  const last = observed.filter((x) => x.count > 0).at(-1);
  const over = sheet?.budgets
    .filter((b) => b.limit !== null && cents(b.spent) > cents(b.limit))
    .sort((a, b) =>
      Number(
        cents(b.spent) - cents(b.limit!) - cents(a.spent) + cents(a.limit!),
      ),
    )[0];
  const actual = last
    ? last.month +
      " posted spending was " +
      fmt(last.expenses) +
      " against " +
      fmt(plan.expenses) +
      " in the plan. " +
      (over
        ? over.category +
          " exceeded the base limit by " +
          money(cents(over.spent) - cents(over.limit!)) +
          " before carry."
        : "Partial months can understate costs.")
    : "Apply a worksheet in Spending to compare your posted activity.";
  useEffect(() => {
    let alive = true;
    const local = () => {
      if (alive) mode("Local calculators");
    };
    if (model)
      model
        .availability()
        .then((s: string) => {
          if (alive)
            mode(
              s === "available" ? "Enable on-device AI" : "Local calculators",
            );
        })
        .catch(local);
    else local();
    return () => {
      alive = false;
      session.current?.destroy();
      session.current = null;
    };
  }, [model]);
  async function enable() {
    if (session.current) {
      session.current.destroy();
      session.current = null;
      mode("Enable on-device AI");
      return;
    }
    wait(true);
    try {
      if (!model) throw Error("On-device model unavailable");
      session.current = await model.create();
      mode("On-device AI on");
    } catch {
      mode("Local calculators");
    } finally {
      wait(false);
    }
  }
  async function ask(q: string) {
    if (!q.trim() || busy) return;
    wait(true);
    Q("");
    let topic = intent(q);
    if (session.current)
      try {
        const aiTopic = await classify(q, session.current);
        if (aiTopic !== "other") topic = aiTopic;
      } catch {
        session.current?.destroy();
        session.current = null;
        mode("Local calculators");
      }
    reply((old) => [...old.slice(-4), { q, topic }]);
    wait(false);
  }
  function answer({ q, topic }: { q: string; topic: Topic }) {
    if (!v) return "Check scenario inputs first.";
    if (topic === "tax") {
      const i = plans.findIndex((name) => q.toUpperCase().includes(name));
      return i >= 0 && i !== account
        ? "Select " + plans[i] + " under contribution room. " + notes[i]
        : tax;
    }
    if (topic === "goals")
      return v.targets.length
        ? "Fund " +
            v.targets[0].name +
            " first. The deadline schedule including one-off costs needs " +
            money(v.need) +
            "/month. The long-term target brings the combined minimum to " +
            money(v.required) +
            "/month."
        : "No open savings goals. Add a target and deadline in Plan.";
    if (topic === "spending") return actual;
    if (topic === "budget")
      return v.margin < 0n
        ? "Your monthly gap is " +
            money(-v.margin) +
            ". Try lowering planned spending or changing a goal deadline."
        : money(v.margin) +
            " remains per month after the modelled targets, about " +
            money(v.weekly) +
            " per week on average.";
    if (topic === "purchase") {
      const n = q.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g);
      const x = attempt(() => {
        if (n?.length !== 1 || /[-−]\s*\$?\d|\d\s*[kKmM]\b|%/.test(q))
          throw Error();
        return amount(n[0]);
      });
      if (!x.ok)
        return "Try ‘Can I afford $250?’ using one amount in plan currency.";
      const left = v.margin - x.data;
      return (
        "One-time cost of " +
        money(x.data) +
        " against one month of margin leaves " +
        money(left) +
        ". " +
        (left < 0n ? "This exceeds the modelled allowance. " : "") +
        "Check Cash calendar for the actual payment date."
      );
    }
    return "I can check a one-off purchase, goal funding, category spending, weekly margin or contribution room. Try a question below.";
  }
  return (
    <div className="br-review">
      <div className="mx-row">
        <div>
          <small>
            {source} · {plan.currency} · From {plan.start}
          </small>
          <h2>Monthly review</h2>
        </div>
        <button onClick={() => go(0)}>Edit plan →</button>
      </div>
      {v ? (
        <section className="mx-panel br-hero">
          <small>
            {v.margin < 0n
              ? "Monthly shortfall"
              : "Monthly margin after targets"}
          </small>
          <h2 className={v.margin < 0n ? "br-low" : ""}>
            {money(v.margin < 0n ? -v.margin : v.margin)}
          </h2>
          <p>
            {v.margin < 0n
              ? "Adjust the plan to close the gap."
              : money(v.weekly) +
                " per week on average beyond planned spending."}{" "}
            Based on projected income, not your bank balance.
          </p>
          <div className="br-meter">
            {[
              v.spending,
              v.reserve,
              v.required,
              v.margin > 0n ? v.margin : 0n,
            ].map((n, i) => (
              <i key={i} style={{ flex: Number(n) }} />
            ))}
          </div>
          <div className="br-legend">
            {["Spending", "Irregular bills", "Savings needed", "Margin"].map(
              (label, i) => (
                <span key={label}>
                  <small>{label}</small>
                  <b>
                    {money([v.spending, v.reserve, v.required, v.margin][i])}
                  </b>
                </span>
              ),
            )}
          </div>
        </section>
      ) : (
        <p role="alert">{!result.ok && result.message}</p>
      )}
      <div className="br-grid">
        <div>
          <section className="mx-panel">
            <h3>Ask MyFinance</h3>
            <p>
              Answers use this scenario and update with your inputs. Questions
              stay on this page.
            </p>
            <div aria-live="polite">
              {chat.map((x, i) => (
                <div key={i} className="br-answer">
                  <b>{x.q}</b>
                  <p>{answer(x)}</p>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ask(question);
              }}
              className="br-form"
            >
              <input
                aria-label="Ask about my budget"
                placeholder="Can I afford $250?"
                value={question}
                onChange={(e) => Q(e.target.value)}
                maxLength={280}
              />
              <button disabled={busy}>Ask</button>
            </form>
            <div className="mx-row">
              {[
                "What's left weekly?",
                "Which goal first?",
                "Where did I overspend?",
                "Tax room?",
              ].map((q) => (
                <button disabled={busy} key={q} onClick={() => ask(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div className="mx-row">
              {ai.includes("on-device") || ai.includes("AI on") ? (
                <button disabled={busy} onClick={enable}>
                  {ai}
                  {ai === "On-device AI on" ? " · Disable" : ""}
                </button>
              ) : (
                <small>{ai}</small>
              )}
              {chat.length > 0 && (
                <button disabled={busy} onClick={() => reply([])}>
                  Clear chat
                </button>
              )}
            </div>
            <small>
              On supported browsers, optional AI routes your question to a
              calculator. It never gets the worksheet or changes a plan.
            </small>
          </section>
          <section className="mx-panel">
            <h3>Compare with activity</h3>
            <p>{actual}</p>
            <button onClick={() => go(14)}>
              Review category limits →
            </button>{" "}
            <button onClick={() => go(2)}>Cash calendar →</button>
          </section>
        </div>
        <div>
          <section className="mx-panel">
            <h3>Test a monthly change</h3>
            <p>
              {fmt(plan.takeHome)} take-home less {fmt(plan.expenses)} planned
              spending. Exclude bills already in the plan.
            </p>
            <div className="mx-fields">
              {field("Extra annual bills", annual, A)}
              {field("Monthly spending cut", cut, C)}
            </div>
            <button
              disabled={!v || v.out === cents(plan.expenses)}
              onClick={() => {
                if (v) {
                  apply({ expenses: decimal(v.out) });
                  A("0");
                  C("0");
                }
              }}
            >
              Apply to plan draft
            </button>{" "}
            <button
              onClick={() => {
                A("0");
                C("0");
              }}
            >
              Reset
            </button>
            <p>
              Only the new total expense is applied. This pauses linked updates.
              Save the plan separately to keep it.
            </p>
          </section>
          <section className="mx-panel">
            <h3>Goal funding order</h3>
            {v?.targets.map((g) => (
              <div className="br-goal" key={g.id}>
                <div className="mx-row">
                  <b>{g.name}</b>
                  <small>
                    {g.months <= 0 ? "Overdue · " : ""}
                    {g.due_month}
                  </small>
                </div>
                <progress max={Number(g.target)} value={Number(g.saved)} />
                <small>
                  {money(g.left)} left · {money(g.allocation)} from this month’s
                  surplus
                </small>
              </div>
            ))}
            {!v?.targets.length && (
              <p>Add a goal in Plan to see how much to set aside.</p>
            )}
            <p>
              Earliest deadline first, including the one-off plan cost. The
              review includes all goals even when Plan excludes them.{" "}
              {v?.later
                ? "Later goals set a minimum savings floor but fall outside the investment forecast."
                : ""}
            </p>
            <button onClick={() => go(0)}>Update savings →</button>
          </section>
        </div>
      </div>
      {plan.currency === "CAD" && <InvestmentTax />}
      {plan.currency === "CAD" && (
        <section className="mx-panel">
          <h3>2026 contribution room</h3>
          <div className="mx-row">
            {plans.map((a, i) => (
              <button key={a} aria-pressed={i === account} onClick={() => B(i)}>
                {a}
              </button>
            ))}
          </div>
          <p>
            {notes[account]}{" "}
            <a target="_blank" rel="noreferrer" href={links[account]}>
              CRA guidance ↗
            </a>
          </p>
          <div className="mx-fields">
            {[
              "Verified room",
              "Deposits since",
              "Proposed deposit",
              "RRSP transfers since",
            ]
              .slice(0, account === 2 ? 4 : 3)
              .map((l, j) => (
                <div key={l}>
                  {field(l, entries[account][j], (s) =>
                    E((old) =>
                      old.map((row, i) =>
                        i === account
                          ? row.map((cell, k) => (j === k ? s : cell))
                          : row,
                      ),
                    ),
                  )}
                </div>
              ))}
          </div>
          <p
            aria-live="polite"
            className={cap.ok && cap.data.after < 0n ? "br-low" : ""}
          >
            {tax}
          </p>
          <small>
            Session estimate only. Verify eligibility and records across all
            accounts. No filing or transfer is performed.
          </small>
          <br />
          <button onClick={() => go(3)}>
            Ontario tax, tuition and job offers →
          </button>
        </section>
      )}
    </div>
  );
}
