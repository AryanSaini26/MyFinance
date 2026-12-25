"use client";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  rolling,
  todayCanada,
  type MonthFact,
  type LiveBudget,
} from "@/lib/live-budget";
import Wealth, { sample } from "./wealth";
import { Portfolio, Lab, Options } from "./lab";
import { Dashboard, Debts, DataHealth, SymbolIcon } from "./cockpit";
import Spending from "./spending";
import type { statement } from "@/lib/statement";
import Calendar from "./calendar";
import {
  calendarDiff,
  timeline,
  example,
  timing,
  type Timeline,
} from "@/lib/timeline";
import { Offers, Risk } from "./decisions";
import Monitor from "./monitor";
import Desk from "./practice";
import { api } from "@/lib/client-api";
import { alternatives, minimumSalary } from "@/lib/planning";
import { savePlan, snapshot, type Revision } from "@/lib/revisions";
import { cents, decimal, type GoalInput } from "@/lib/goal-plan";
import { solveWealth, wealthInput, type WealthInput } from "@/lib/wealth-plan";
import { Metrics, fmt, download, attempt, Grid } from "./instruments";
import "./suite.css";
import "./balance.css";
const tabs = [
  "Plan",
  "Break-even",
  "Cash calendar",
  "Job offers",
  "Stress test",
  "Portfolio",
  "Strategy lab",
  "Options",
  "Rate watch",
  "History",
  "Paper desk",
  "Overview",
  "Balance sheet",
  "Data health",
  "Spending",
];
type Props = {
  currency: WealthInput["currency"];
  start: string;
  offline?: GoalInput[];
  observed?: {
    month: string;
    income: string;
    expenses: string;
    count: number;
  }[];
};
function Comparison({
  row,
  p,
  goals,
  calendar,
  observed,
}: {
  row: Revision;
  calendar: Timeline;
  observed: Props["observed"];
  p: WealthInput;
  goals: GoalInput[];
}) {
  const prev = attempt(() =>
    row.payload.calendar ? timeline(row.payload.calendar) : null,
  );
  const next = attempt(() => timeline(calendar));
  const old = row.payload.observations ?? [];
  const changes = (observed ?? []).flatMap((x) => {
    const other = old.find((y) => x.month === y.month);
    return other &&
      (Number(x.income) !== Number(other.income) ||
        Number(x.expenses) !== Number(other.expenses))
      ? [
          [
            x.month,
            fmt(Number(x.income) - Number(other.income)),
            fmt(Number(x.expenses) - Number(other.expenses)),
          ],
        ]
      : [];
  });
  const before = row.payload.plan,
    original = cents(row.result.takeHome),
    refreshed = cents(solveWealth(before, goals).takeHome),
    after = cents(solveWealth(p, goals).takeHome),
    editsFirst = cents(solveWealth(p, row.payload.goals).takeHome),
    interaction = after - refreshed - editsFirst + original;
  const calendarChanges =
    row.payload.calendar && next.ok
      ? calendarDiff(row.payload.calendar, calendar)
      : [];
  const changed = (Object.keys(p) as (keyof WealthInput)[]).filter(
    (k) => before[k] !== p[k],
  );
  return (
    <div className="mx-panel">
      <h3>
        Changes since {row.payload.name} · v{row.revision}
      </h3>
      <Metrics
        rows={[
          ["Goal changes first", fmt(decimal(refreshed - original))],
          ["Then edits to plan", fmt(decimal(after - refreshed))],
          ["Monthly change", fmt(decimal(after - original))],
        ]}
      />
      {interaction !== 0n && (
        <p>
          Changing the plan first would assign{" "}
          {fmt(decimal(editsFirst - original))}/mo to edits and{" "}
          {fmt(decimal(after - editsFirst))}/mo to goals. The order changes the
          attribution by{" "}
          {fmt(decimal(interaction < 0n ? -interaction : interaction))}/mo. The
          total stays the same.
        </p>
      )}
      {calendarChanges.length > 0 && (
        <details>
          <summary>
            Cash schedule changes · {calendarChanges.length} entries
          </summary>
          <Grid
            head={["Version", "Schedule or opening balance"]}
            rows={calendarChanges}
          />
          <p>
            Edited entries appear once on each side. Amounts are in {p.currency}
            .
          </p>
        </details>
      )}
      {prev.ok && prev.data && next.ok && (
        <p>
          Opening cash gap changed from {fmt(prev.data.needed)} to{" "}
          {fmt(next.data.needed)}. First reserve breach changed from{" "}
          {prev.data.first ?? "none"} to {next.data.first ?? "none"}.
        </p>
      )}
      {!!changes.length && (
        <>
          <p>
            Posted changes for overlapping months. Use posted cash flow in Plan
            to explicitly update your budget.
          </p>
          <Grid
            head={["Month", "Income change", "Spending change"]}
            rows={changes}
          />
        </>
      )}
      <Grid
        head={["Assumption", "Saved", "Now"]}
        rows={changed.map((k) => [k, String(before[k]), String(p[k])])}
      />
      <p>
        Goal amounts are remaining balances. The goal effect holds prior
        assumptions fixed. Rates use basis points.
      </p>
      <Grid
        head={["Goal", "Saved snapshot", "Current snapshot"]}
        rows={[
          ...new Set([...row.payload.goals, ...goals].map((g) => g.id)),
        ].map((id) => {
          const a = row.payload.goals.find((g) => g.id === id),
            b = goals.find((g) => g.id === id);
          const describe = (g?: GoalInput) =>
            g
              ? fmt(decimal(cents(g.target) - cents(g.saved))) +
                " by " +
                g.due_month
              : "—";
          return [b?.name ?? a?.name, describe(a), describe(b)];
        })}
      />
    </div>
  );
}
function Limits({ p, goals }: { p: WealthInput; goals: GoalInput[] }) {
  const a = useMemo(() => alternatives(p, goals), [p, goals]);
  const r = solveWealth(p, goals);
  const max = cents(p.takeHome) - cents(r.required);
  const gross = p.currency === "CAD" ? minimumSalary(Number(r.annual)) : null;
  return (
    <>
      <h2>What would make this work?</h2>
      <p>
        Hold the goal and modeled return fixed. Change one constraint at a time.
      </p>
      <Metrics
        rows={[
          ["First feasible year-end", a.earliest ?? "Beyond search"],
          [
            "Spending limit / mo",
            max < 0n ? "Income too low" : fmt(decimal(max)),
          ],
          [
            "Total cost in month " + p.costMonth,
            a.maximum === null ? "No room" : fmt(a.maximum),
          ],
        ]}
      />
      <div className="mx-panel">
        <h3>
          {r.binding
            ? "The " + r.binding + " deadline sets your budget"
            : "Your terminal target sets your budget"}
        </h3>
        <p>
          Across the selected {p.years} years, {fmt(r.takeHome)} monthly
          take-home covers {fmt(p.expenses)} spending and {fmt(r.required)}{" "}
          saving.{" "}
          {Number(r.gap) > 0
            ? "The monthly shortfall is " + fmt(r.gap) + "."
            : "The remaining monthly margin is " + fmt(-Number(r.gap)) + "."}
        </p>
        {gross !== null && (
          <p>
            That corresponds to approximately {fmt(gross)} in annual gross
            salary using the 2026 Ontario employee model. Review assumptions in
            Job offers.
          </p>
        )}
        <p>
          The year search checks complete years through year 50. Maximum cost
          replaces the existing one-time cost, up to the input limit. No room
          means even a zero cost misses the plan.
        </p>
      </div>
    </>
  );
}
const storage = "myfinance-standalone-v1-";
function localRows(key: string): Revision[] {
  const data = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(data)) throw Error("Check local storage");
  return data.map((x) => ({
    ...snapshot(savePlan.parse(x.payload)),
    created: String(x.created),
    archived: !!x.archived,
  }));
}
export default function Suite({
  currency,
  start,
  offline,
  observed: bankMonths = [],
}: Props) {
  const [worksheet, link] = useState<ReturnType<typeof statement> | null>(null);
  const [follow, watch] = useState(false);
  const [partial, include] = useState(false);
  const [updated, mark] = useState("");
  const [budget, publish] = useState<LiveBudget | null>(null);
  const live = follow ? budget : null;
  const observed = live?.observations ?? worksheet?.observations ?? bankMonths;
  useEffect(() => {
    if (!follow || offline) return;
    const controller = new AbortController();
    let busy = false;
    async function sync() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const asOf = todayCanada();
        const rows = await api<{ months: MonthFact[] }>(
          "analytics?month=" +
            asOf.slice(0, 7) +
            "&currency=" +
            currency +
            "&postedThrough=" +
            asOf,
          "GET",
          undefined,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const result = rolling(rows.months, { months: 3, partial }, asOf);
        publish(result);
        mark(
          result
            ? "Updated " + new Date().toLocaleTimeString()
            : "No eligible posted activity. Showing your manual assumptions.",
        );
      } catch {
        if (!controller.signal.aborted) {
          publish(null);
          mark(
            "Could not refresh. Showing manual assumptions. Retrying in a minute.",
          );
        }
      } finally {
        busy = false;
      }
    }
    void sync();
    const timer = setInterval(sync, 60000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [currency, follow, partial, offline]);
  const [calendar, setCalendar] = useState<Timeline>(() => example(start));
  const [base, branch] = useState<number>();
  const [tab, open] = useState(offline ? 11 : 0),
    [seen, visit] = useState<number[]>([0]);
  const go = (i: number) => {
    visit((s) => (s.includes(i) ? s : [...s, i]));
    open(i);
    requestAnimationFrame(() => {
      const top = document.querySelector(".mx-toolbar");
      if (top && top.getBoundingClientRect().bottom < 0)
        top.scrollIntoView({ block: "start" });
    });
  };
  const [manual, edit] = useState(() => sample(currency, start)),
    [epoch, reset] = useState(0);
  const plan = useMemo(
    () =>
      live
        ? { ...manual, takeHome: live.takeHome, expenses: live.expenses }
        : manual,
    [manual, live],
  );
  const [goals, setGoals] = useState<GoalInput[] | null>(offline ?? null),
    [frozen, freeze] = useState<number | null>(null);
  const [rows, list] = useState<Revision[]>([]),
    [name, rename] = useState("My plan"),
    [notice, notify] = useState(""),
    [busy, lock] = useState(false),
    [selected, compare] = useState<Revision | null>(null),
    [archived, filter] = useState(false);
  const [localGoalText, change] = useState(
      () =>
        offline
          ?.map((g) => [g.name, g.target, g.saved, g.due_month].join(","))
          .join("\n") ?? "",
    ),
    [loading, load] = useState(false);
  const key = storage + currency,
    version = rows[0]?.revision ?? 0;
  const request = useRef({ body: "", id: "" });
  const message = (e: unknown) =>
    notify(e instanceof Error ? e.message : "Could not load data");
  const refresh = useCallback(async () => {
    load(true);
    try {
      const facts =
        offline ?? (await api<GoalInput[]>("goals?currency=" + currency));
      setCalendar((old) =>
        old.funding
          ? {
              ...old,
              funding: old.funding.filter((r) =>
                facts.some((g) => g.id === r.id && !offline),
              ),
            }
          : old,
      );
      setGoals(facts);
      if (offline)
        change(
          offline
            .map((g) => [g.name, g.target, g.saved, g.due_month].join(","))
            .join("\n"),
        );
      freeze(null);
      notify("");
    } catch (e) {
      message(e);
    } finally {
      load(false);
    }
  }, [offline, currency]);
  const history = useCallback(
    async (before?: number) => {
      try {
        const found = offline
          ? localRows(key)
          : await api<Revision[]>(
              "goals/versions?currency=" +
                currency +
                (before ? "&before=" + before : ""),
            );
        list((old) => (before ? [...old, ...found] : found));
      } catch (e) {
        message(e);
      }
    },
    [offline, key, currency],
  );
  useEffect(() => {
    void refresh();
    void history();
  }, [refresh, history]);
  const calculate = useCallback(
    async (p: WealthInput) => solveWealth(p, goals ?? []),
    [goals],
  );
  const valid = wealthInput.safeParse(plan).success && goals !== null;
  const r = useMemo(
    () => (valid ? solveWealth(plan, goals ?? []) : null),
    [plan, goals, valid],
  );
  const apply = (p: Partial<WealthInput>) => {
    watch(false);
    edit({ ...plan, ...p });
    reset((k) => k + 1);
    go(0);
  };
  const save = async () => {
    if (!valid || !goals || busy) return;
    lock(true);
    try {
      const input = {
        schema: 1,
        parent: version,
        name,
        plan,
        goals,
        calendar,
        observations: observed,
        basedOn: base,
      };
      const body = JSON.stringify(input);
      if (request.current.body !== body)
        request.current = { body, id: crypto.randomUUID() };
      const draft = savePlan.parse({ ...input, request: request.current.id });
      if (offline) {
        const all = localRows(key);
        if (!all.some((x) => x.payload.request === draft.request)) {
          if (all.length !== version)
            throw Error("Refresh history before saving");
          localStorage.setItem(key, JSON.stringify([snapshot(draft), ...all]));
        }
      } else await api("goals/versions", "POST", draft);
      notify("Saved v" + (version + 1) + " · Plan, calendar and goals");
      await history();
    } catch (e) {
      message(e);
    } finally {
      lock(false);
    }
  };
  const archive = async (row: Revision) => {
    try {
      if (offline)
        localStorage.setItem(
          key,
          JSON.stringify(
            localRows(key).map((x) =>
              x.revision === row.revision
                ? { ...x, archived: !row.archived }
                : x,
            ),
          ),
        );
      else
        await api("goals/versions", "PATCH", {
          revision: row.revision,
          currency,
          archived: !row.archived,
        });
      await history();
    } catch (e) {
      message(e);
    }
  };
  const actuals = observed.filter((x) => x.count > 0);
  const mean = (k: "income" | "expenses") =>
    (actuals.reduce((s, x) => s + Number(x[k]), 0) / actuals.length).toFixed(2);
  return (
    <section className="mx" aria-label="Finance workspace">
      <div className="mx-top">
        <span>
          MyFinance <i>/</i> Planning
        </span>
        <span>
          {plan.start} · {currency} · {offline ? "Offline" : "Signed in"} ·{" "}
          {frozen !== null ? "Frozen goals v" + frozen : "Scenario"}
        </span>
      </div>
      <div className="mx-shell">
        <nav aria-label="Planning tools">
          {(
            [
              ["Overview", [11, 12]],
              ["Activity", [14]],
              ["Plan", [0, 1, 2, 3, 4]],
              ["Markets", [5, 6, 10, 7]],
              ["More", offline ? [8, 9] : [8, 9, 13]],
            ] as [string, number[]][]
          ).map(([title, links]) => (
            <div key={title}>
              <small>{title}</small>
              {links.map((i) => (
                <button key={i} aria-pressed={tab === i} onClick={() => go(i)}>
                  <SymbolIcon i={i} />
                  {tabs[i]}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="mx-body">
          <label className="mx-mobile">
            Workspace
            <select
              value={tab}
              aria-label="Select workspace"
              onChange={(e) => go(Number(e.target.value))}
            >
              {[
                11,
                14,
                0,
                1,
                2,
                3,
                4,
                12,
                5,
                6,
                10,
                7,
                8,
                9,
                ...(offline ? [] : [13]),
              ].map((i) => (
                <option key={i} value={i}>
                  {tabs[i]}
                </option>
              ))}
            </select>
          </label>
          <div className="mx-row mx-toolbar">
            <div className="mx-row">
              <b>{r ? "Need " + fmt(r.takeHome) + "/mo" : "Check plan"}</b>
              <small>{r && "by " + r.end}</small>
            </div>
            <div className="mx-row">
              <input
                aria-label="Scenario name"
                maxLength={60}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <button
                disabled={
                  !valid ||
                  !name.trim() ||
                  busy ||
                  loading ||
                  !timing.safeParse(calendar).success
                }
                className="mx-go"
                onClick={save}
              >
                Save plan
              </button>
            </div>
          </div>
          {!timing.safeParse(calendar).success && (
            <p role="alert">
              Fix dates and amounts in Cash calendar before saving.
            </p>
          )}
          {!offline && (tab === 0 || tab === 11) && (
            <div className="mx-panel">
              <div className="mx-row">
                <div>
                  <strong>Plan from transactions</strong>
                  <p>
                    Average posted income and spending across active months in a
                    three-month window. Transfers and pending charges are
                    excluded. Refreshes every minute while visible in this
                    session. Editing the plan stops updates.
                  </p>
                </div>
                <button
                  onClick={() => {
                    watch(!follow);
                    publish(null);
                    mark("Checking posted transactions…");
                  }}
                >
                  {follow ? "Return to manual plan" : "Follow bank activity"}
                </button>
              </div>
              {follow && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={partial}
                      onChange={(e) => {
                        publish(null);
                        mark("Refreshing…");
                        include(e.target.checked);
                      }}
                    />{" "}
                    Include this partial month
                  </label>
                  <p role="status">
                    {updated}
                    {live &&
                      " · " +
                        live.start +
                        " to " +
                        live.stop +
                        " · " +
                        fmt(live.takeHome) +
                        " in · " +
                        fmt(live.expenses) +
                        " out · " +
                        fmt(live.net) +
                        " left per month"}
                  </p>
                </>
              )}
            </div>
          )}
          {tab === 11 && r && goals && (
            <Dashboard
              p={plan}
              r={r}
              goals={goals}
              calendar={calendar}
              go={go}
            />
          )}
          {seen.includes(12) && (
            <div hidden={tab !== 12}>
              <Debts p={plan} />
            </div>
          )}
          {seen.includes(14) && (
            <div hidden={tab !== 14}>
              <Spending
                currency={currency}
                clear={() => link(null)}
                apply={(report) => {
                  const mean = (k: "income" | "expenses") => {
                    const n = BigInt(report.observations.length);
                    return decimal(
                      (report.observations.reduce(
                        (a, x) => a + cents(x[k]),
                        0n,
                      ) +
                        n / 2n) /
                        n,
                    );
                  };
                  link(report);
                  apply({
                    takeHome: mean("income"),
                    expenses: mean("expenses"),
                  });
                  notify(
                    "Statement averages applied. Review partial months before saving.",
                  );
                }}
              />
            </div>
          )}
          {tab === 13 && !offline && <DataHealth currency={currency} />}
          {notice && (
            <div role="status" className="mx-row">
              <p>{notice}</p>
              <button onClick={() => notify("")}>Dismiss</button>
            </div>
          )}
          {(!goals || frozen !== null) && (
            <div className="mx-row">
              <p>
                {goals
                  ? "Replaying stored goal amounts."
                  : "Waiting for goal data."}
              </p>
              <button disabled={loading} onClick={refresh}>
                {offline ? "Reset goals" : "Refresh goals"}
              </button>
            </div>
          )}
          <div hidden={tab !== 0}>
            {plan.start !== calendar.start.slice(0, 7) && (
              <p>
                Calendar starts in {calendar.start.slice(0, 7)}. Verify its
                opening dates independently.
              </p>
            )}
            {worksheet && (
              <p>
                Using a local statement snapshot.{" "}
                <button onClick={() => link(null)}>
                  Unlink statement and keep current inputs
                </button>
              </p>
            )}
            {actuals.length > 0 && (
              <details>
                <summary>
                  Use posted cash flow · {actuals.length} months with activity
                </summary>
                <Grid
                  head={["Month", "In", "Out"]}
                  rows={actuals.map((x) => [
                    x.month,
                    fmt(x.income),
                    fmt(x.expenses),
                  ])}
                />
                <p>
                  Months with entries may be incomplete. Transfers and pending
                  entries are excluded.
                </p>
                <button
                  onClick={() =>
                    apply({
                      takeHome: mean("income"),
                      expenses: mean("expenses"),
                    })
                  }
                >
                  Apply monthly averages
                </button>
              </details>
            )}
            {offline && (
              <details>
                <summary>Edit example goals · {goals?.length}</summary>
                <p>
                  One goal per row. Enter name, target, saved and YYYY-MM. Apply
                  an empty list to remove all goals.
                </p>
                <button
                  onClick={() =>
                    change(
                      goals
                        ?.map((g) =>
                          [g.name, g.target, g.saved, g.due_month].join(","),
                        )
                        .join("\n") ?? "",
                    )
                  }
                >
                  Load current goals
                </button>
                <textarea
                  aria-label="Offline goals"
                  rows={3}
                  value={localGoalText}
                  onChange={(e) => change(e.target.value)}
                />
                <button
                  onClick={() => {
                    const parsed = attempt(() =>
                      savePlan.shape.goals.parse(
                        localGoalText.trim()
                          ? localGoalText
                              .trim()
                              .split(/\r?\n/)
                              .map((line, i) => {
                                const [
                                  name,
                                  target,
                                  saved,
                                  due_month,
                                  ...rest
                                ] = line.split(",").map((x) => x.trim());
                                if (
                                  rest.length ||
                                  !name ||
                                  !(Number(target) > 0) ||
                                  Number(saved) < 0
                                )
                                  throw Error();
                                return {
                                  id: String(i),
                                  name,
                                  target,
                                  saved,
                                  due_month,
                                };
                              })
                          : [],
                      ),
                    );
                    if (!parsed.ok)
                      return notify("Check goal names, amounts and months.");
                    setCalendar((old) => ({ ...old, funding: undefined }));
                    setGoals(parsed.data);
                    freeze(null);
                    notify("Updated scenario goals");
                  }}
                >
                  Apply goals
                </button>
              </details>
            )}
            {goals && (
              <Wealth
                key={
                  epoch +
                  "-" +
                  (live ? live.takeHome + "-" + live.expenses : "manual")
                }
                initial={plan}
                changed={(next) => {
                  watch(false);
                  edit(next);
                }}
                currency={currency}
                start={start}
                calculate={calculate}
              />
            )}
          </div>
          {tab === 1 && r && <Limits p={plan} goals={goals!} />}
          {seen.includes(2) && (
            <div hidden={tab !== 2}>
              <Calendar
                localRows={worksheet?.rows}
                goals={goals ?? []}
                currency={offline ? undefined : currency}
                key={epoch + "-" + (base ?? 0)}
                v={calendar}
                set={setCalendar}
              />
            </div>
          )}
          {seen.includes(3) && r && (
            <div hidden={tab !== 3}>
              <Offers
                p={plan}
                r={r}
                apply={(takeHome, expenses) => apply({ takeHome, expenses })}
              />
            </div>
          )}
          {seen.includes(4) && r && (
            <div hidden={tab !== 4}>
              <Risk
                remote={!offline}
                key={JSON.stringify([plan, goals])}
                p={plan}
                r={r}
              />
            </div>
          )}
          {!r && [1, 3, 4, 11].includes(tab) && (
            <p>Complete the Plan fields first.</p>
          )}
          {seen.includes(5) && (
            <div hidden={tab !== 5}>
              <Portfolio apply={(invested) => apply({ invested })} />
            </div>
          )}
          {seen.includes(6) && (
            <div hidden={tab !== 6}>
              <Lab />
            </div>
          )}
          {seen.includes(7) && (
            <div hidden={tab !== 7}>
              <Options />
            </div>
          )}
          {seen.includes(8) && (
            <div hidden={tab !== 8}>
              <Monitor offline={!!offline} />
            </div>
          )}
          {seen.includes(10) && (
            <div hidden={tab !== 10}>
              <Desk />
            </div>
          )}
          {tab === 9 && (
            <>
              <h2>Scenario history</h2>
              <details>
                <summary>Restore an exported scenario</summary>
                <p>
                  Open an exported JSON as a new draft. Results are recalculated
                  for {currency}. Original transactions and archived versions
                  stay separate.
                </p>
                <label>
                  Import scenario
                  <input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const target = e.currentTarget,
                        file = target.files?.[0];
                      if (!file) return;
                      target.value = "";
                      try {
                        if (file.size > 500000) throw Error();
                        const z = savePlan.parse(
                          JSON.parse(await file.text()).payload,
                        );
                        if (
                          z.plan.currency !== currency ||
                          (!z.calendar && z.plan.start > "9997-12")
                        )
                          throw Error();
                        setGoals(z.goals);
                        setCalendar(z.calendar ?? example(z.plan.start));
                        rename(z.name);
                        branch(undefined);
                        freeze(z.parent + 1);
                        change(
                          z.goals
                            .map((g) =>
                              [g.name, g.target, g.saved, g.due_month].join(
                                ",",
                              ),
                            )
                            .join("\n"),
                        );
                        link(null);
                        compare(null);
                        apply(z.plan);
                        notify(
                          "Opened an imported draft with frozen goals. Save to keep a copy.",
                        );
                      } catch {
                        notify(
                          "Could not restore. Choose an exported " +
                            currency +
                            " scenario JSON.",
                        );
                      }
                    }}
                  />
                </label>
              </details>
              {offline && rows.length > 0 && (
                <details>
                  <summary>Local data controls</summary>
                  <p>
                    Clears scenario versions for this currency and file in this
                    browser. Downloaded exports remain separate.
                  </p>
                  <button
                    onClick={() => {
                      if (
                        confirm(
                          "Delete all saved " +
                            currency +
                            " scenarios for this workspace?",
                        )
                      ) {
                        try {
                          localStorage.removeItem(key);
                          list([]);
                          branch(undefined);
                          compare(null);
                          notify(
                            "Saved history cleared. Reload to discard the current draft.",
                          );
                        } catch {
                          notify("Storage unavailable.");
                        }
                      }
                    }}
                  >
                    Delete local history
                  </button>
                </details>
              )}
              <p>
                Save plan records assumptions, goals, calendar, posted monthly
                totals and results{" "}
                {offline
                  ? "in this browser’s local storage"
                  : "in this account"}
                . Other labs are temporary. Reopen a version to edit a copy.
              </p>
              <div className="mx-row">
                <button onClick={() => void history()}>Refresh history</button>
                <label>
                  <input
                    type="checkbox"
                    checked={archived}
                    onChange={(e) => filter(e.target.checked)}
                  />{" "}
                  Include archived
                </label>
              </div>
              {selected && r && (
                <Comparison
                  calendar={calendar}
                  observed={observed}
                  row={selected}
                  p={plan}
                  goals={goals!}
                />
              )}
              {!rows.length && <p>No saved scenarios yet.</p>}
              {rows
                .filter((x) => !x.archived || archived)
                .map((x) => (
                  <div key={x.revision} className="mx-panel">
                    <div className="mx-row">
                      <h3>
                        {x.payload.name} · v{x.revision}
                        {x.payload.basedOn ? " from v" + x.payload.basedOn : ""}
                      </h3>
                      <small>
                        {new Date(x.created).toLocaleString()} ·{" "}
                        {x.result.version}
                      </small>
                    </div>
                    <p>
                      {fmt(x.result.takeHome)}/mo required ·{" "}
                      {fmt(x.result.target)} by {x.result.end}
                    </p>
                    <div className="mx-row">
                      <button
                        onClick={() => {
                          link(null);
                          setGoals(x.payload.goals);
                          setCalendar(
                            x.payload.calendar ?? example(x.payload.plan.start),
                          );
                          branch(x.revision);
                          change(
                            x.payload.goals
                              .map((g) =>
                                [g.name, g.target, g.saved, g.due_month].join(
                                  ",",
                                ),
                              )
                              .join("\n"),
                          );
                          freeze(x.revision);
                          rename(x.payload.name);
                          apply(x.payload.plan);
                        }}
                      >
                        Reopen copy
                      </button>
                      <button onClick={() => compare(x)}>
                        Compare to draft
                      </button>
                      <button
                        onClick={() =>
                          download("scenario-" + x.revision + ".json", x)
                        }
                      >
                        Export
                      </button>
                      <button onClick={() => archive(x)}>
                        {x.archived ? "Unarchive" : "Archive"}
                      </button>
                    </div>
                  </div>
                ))}
              {!offline &&
                rows.length > 0 &&
                rows[rows.length - 1].revision > 1 && (
                  <button
                    onClick={() => history(rows[rows.length - 1].revision)}
                  >
                    Earlier versions
                  </button>
                )}
            </>
          )}
          <footer>
            Planning estimates · {currency} · No transactions executed · Save
            plan includes the plan, goals, calendar and monthly totals. Other
            tools are temporary.
          </footer>
        </div>
      </div>
    </section>
  );
}
