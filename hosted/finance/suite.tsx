"use client";
import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { Goals, Jump } from "./shortcuts";
import type { Ticket, Replay } from "./markets";
import Wealth, { sample } from "./wealth";

import { Dashboard, Debts } from "./cockpit";
import { Storage } from "./cloud";
import BankSync, { type Flow } from "./bank-sync";

import { asSheet } from "@/lib/bank";
import { sampleStatement, statement, type Sheet } from "@/lib/statement";

import {
  calendarDiff,
  timeline,
  example,
  timing,
  type Timeline,
} from "@/lib/timeline";
import { Offers, Risk } from "./decisions";

import { api, RequestError } from "@/lib/client-api";
import { alternatives, minimumSalary } from "@/lib/planning";
import {
  explain,
  monthlyMean,
  savePlan,
  snapshot,
  type Revision,
} from "@/lib/revisions";
import { cents, decimal, type GoalInput } from "@/lib/goal-plan";
import { solveWealth, wealthInput, type WealthInput } from "@/lib/wealth-plan";
import { Metrics, fmt, download, attempt, Grid } from "./instruments";
import "./suite.css";
import "./balance.css";
import "./design.css";
import "./workspace.css";
import { Navigation, SectionLinks, tabs } from "./navigation";
import { ArrowUpRight, Moon, Sun, MessageCircle } from "lucide-react";
const Review = lazy(() => import("./review"));
const Options = lazy(async () => ({
  default: (await import("./lab")).Options,
}));
const Lab = lazy(async () => ({ default: (await import("./lab")).Lab }));
const Portfolio = lazy(async () => ({
  default: (await import("./lab")).Portfolio,
}));
const Desk = lazy(() => import("./practice"));
const Markets = lazy(() => import("./markets"));
const Calendar = lazy(() => import("./calendar"));
const Spending = lazy(() => import("./spending"));
const Monitor = lazy(() => import("./monitor"));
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
  const delta = explain(row, p, goals, observed ?? []);
  const changes = delta.months;
  const before = row.payload.plan,
    original = cents(row.result.takeHome),
    refreshed = cents(solveWealth(before, goals).takeHome),
    after = cents(solveWealth(p, goals).takeHome),
    editsFirst = cents(solveWealth(p, row.payload.goals).takeHome),
    interaction = after - refreshed - editsFirst + original + delta.policy;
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
          ["Calculation rule change", fmt(decimal(delta.policy))],
          ["Goal changes", fmt(decimal(delta.goals))],
          [
            "Observed spending",
            delta.spending === null
              ? "No comparison"
              : fmt(decimal(delta.spending)),
          ],
          ["Overrides & other edits", fmt(decimal(delta.rest))],
          ["Monthly change", fmt(decimal(after - original))],
        ]}
      />
      <p>
        The first step reruns the saved assumptions with current rules. Next
        come goal edits. When both versions have monthly records, average
        spending is the baseline. Remaining changes include overrides, so
        ignoring new statement amounts offsets their effect. Income affects the
        gap, not the amount required.
      </p>
      {interaction !== 0n && (
        <p>
          Changing the plan first would assign{" "}
          {fmt(decimal(editsFirst - original - delta.policy))}/mo to edits and{" "}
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
            Posted changes across the two windows. Added or removed months show
            their full amounts with the corresponding sign. Use posted cash flow
            in Plan to explicitly update your budget.
          </p>
          <Grid
            head={["Month", "Status", "Income change", "Spending change"]}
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
function Limits({
  p,
  goals,
  apply,
}: {
  p: WealthInput;
  goals: GoalInput[];
  apply: (changes: Partial<WealthInput>) => void;
}) {
  const a = useMemo(() => alternatives(p, goals), [p, goals]);
  const r = solveWealth(p, goals);
  const max = cents(p.takeHome) - cents(r.required);
  const gross = p.currency === "CAD" ? minimumSalary(Number(r.annual)) : null;
  return (
    <>
      <div className="surface tradeoffs">
        <h2>What would close the gap?</h2>
        <p>
          {Number(r.gap) > 0
            ? fmt(r.gap) + " more per month is needed."
            : "Your plan already covers this target."}{" "}
          Each option changes one assumption in your draft.
        </p>
        {[
          {
            name: "Monthly take-home",
            value: fmt(r.takeHome),
            changes: { takeHome: r.takeHome },
            action: "Set income",
          },
          {
            name: "Monthly spending limit",
            value: max < 0n ? "Income too low" : fmt(decimal(max)),
            changes: max < 0n ? null : { expenses: decimal(max) },
            action: "Set spending",
          },
          {
            name: "Earliest achievable year-end",
            value: a.earliest ?? "Beyond 50 years",
            changes: a.earliest
              ? {
                  years: Math.round(
                    ((Number(a.earliest.slice(0, 4)) -
                      Number(p.start.slice(0, 4))) *
                      12 +
                      Number(a.earliest.slice(5)) -
                      Number(p.start.slice(5)) +
                      1) /
                      12,
                  ),
                }
              : null,
            action: "Set horizon",
          },
          {
            name: "Maximum cost in month " + p.costMonth,
            value: a.maximum === null ? "No room" : fmt(a.maximum),
            changes: a.maximum === null ? null : { cost: a.maximum },
            action: "Set cost",
          },
        ].map(({ name, value, changes, action }) => {
          const patch =
            changes && "years" in changes && changes.years !== undefined
              ? {
                  ...changes,
                  costMonth: Math.min(p.costMonth, changes.years * 12),
                }
              : changes;
          return (
            <div key={name}>
              <span>
                {name}
                <b>{value}</b>
              </span>
              <button
                disabled={
                  !patch || !wealthInput.safeParse({ ...p, ...patch }).success
                }
                onClick={() => patch && apply(patch)}
              >
                {action}
              </button>
            </div>
          );
        })}
      </div>
      <div className="mx-panel">
        <h3>
          {r.binding
            ? "The " + r.binding + " deadline sets your budget"
            : "Your investment target sets your budget"}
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
  const [restarts, restart] = useState({ options: 0, desk: 0, lab: 0 });
  const [contract, setContract] = useState<Ticket>(),
    [marketBars, setMarketBars] = useState<Replay>(),
    [deskBars, setDeskBars] = useState<Replay>();

  const [synced, inject] = useState<{ text: string; version: number }>();
  const [worksheet, link] = useState<ReturnType<typeof statement> | null>(null);
  const [savedTotals, retain] = useState<Revision["payload"]["observations"]>();
  const [flow, setFlow] = useState<Flow | null>(null);
  const [detached, pause] = useState(false);
  const receive = useCallback((v: Flow | null) => {
    setFlow(v);
    if (!v) pause(false);
  }, []);
  const following = flow && !detached && currency === "CAD" ? flow : null;
  const actual = following?.budget;
  const [draft, setDraft] = useState<{
    sheet: Sheet | null;
    example: boolean;
  }>();
  const onSheet = useCallback(
    (sheet: Sheet | null, example: boolean) => setDraft({ sheet, example }),
    [],
  );
  const linkedBook = following?.book;
  const activity = useMemo(() => {
    if (linkedBook) {
      try {
        return {
          sheet: statement(asSheet(linkedBook), "", ""),
          label: following?.demo ? "Example bank ledger" : "Linked bank ledger",
        };
      } catch {
        return { sheet: null, label: "Linked ledger unavailable" };
      }
    }
    if (draft)
      return {
        sheet: draft.sheet,
        label: draft.example ? "Example statement" : "Spending draft",
      };
    return {
      sheet: statement(sampleStatement, "", ""),
      label: "Example statement",
    };
  }, [linkedBook, following?.demo, draft]);
  const [view, changeView] = useState<"Activity" | "Forecast" | null>(null);
  const observed = following
    ? (actual?.observations ?? [])
    : (worksheet?.observations ?? savedTotals ?? bankMonths);
  const [manualCalendar, setCalendar] = useState<Timeline>(() =>
    example(start),
  );
  const calendar = following?.base.calendar ?? manualCalendar;
  const [base, branch] = useState<number>();
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const sync = () => {
      try {
        const saved = localStorage.getItem("mf-appearance");
        setDark(saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
      } catch {}
    };
    const frame = requestAnimationFrame(sync);
    const preference = matchMedia("(prefers-color-scheme: dark)");
    preference.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => {
      cancelAnimationFrame(frame);
      preference.removeEventListener("change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  function switchMode() {
    setDark(!dark);
    try {
      localStorage.setItem("mf-appearance", dark ? "light" : "dark");
    } catch {}
  }
  const [tab, open] = useState(11),
    [seen, visit] = useState<number[]>([0]);
  const go = useCallback(
    (i: number, restore = false) => {
      if (!tabs[i] || (i === 13 && offline)) return;
      if (
        !restore &&
        typeof window !== "undefined" &&
        location.hash !== "#" + tabs[i].toLowerCase().replace(/[^a-z]+/g, "-")
      )
        window.history.pushState(
          null,
          "",
          "#" + tabs[i].toLowerCase().replace(/[^a-z]+/g, "-"),
        );

      visit((s) => (s.includes(i) ? s : [...s, i]));
      open(i);
      requestAnimationFrame(() => {
        const top = document.querySelector<HTMLElement>(".mx-body");
        if (!restore) top?.focus({ preventScroll: true });
        const link = top?.querySelector<HTMLElement>(
          '.section-links [aria-current="page"]',
        );
        if (link && link.parentElement) {
          const nav = link.parentElement;
          const pos = link.offsetLeft;
          if (
            pos < nav.scrollLeft ||
            pos + link.offsetWidth > nav.scrollLeft + nav.clientWidth
          )
            nav.scrollLeft = Math.max(
              0,
              pos - (nav.clientWidth - link.offsetWidth) / 2,
            );
        }
        if (top && top.getBoundingClientRect().top < -20)
          top.scrollIntoView({ block: "start" });
      });
    },
    [offline],
  );
  useEffect(() => {
    const update = () => {
      const i = tabs.findIndex(
        (t) =>
          t.toLowerCase().replace(/[^a-z]+/g, "-") === location.hash.slice(1),
      );
      if (i >= 0) go(i, true);
      else if (!location.hash) go(11, true);
    };
    window.addEventListener("hashchange", update);
    const frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", update);
    };
  }, [go]);
  const [goalsDirty, setGoalsDirty] = useState(false);
  const [manual, edit] = useState(() => sample(currency, start)),
    [epoch, reset] = useState(0);
  const [manualGoals, setGoals] = useState<GoalInput[] | null>(offline ?? null),
    [frozen, freeze] = useState<number | null>(null);
  const [rows, list] = useState<Revision[]>([]),
    [manualName, rename] = useState("My plan"),
    [notice, notify] = useState(""),
    [busy, lock] = useState(false),
    [selected, compare] = useState<Revision | null>(null),
    [archived, filter] = useState(false);
  const plan = useMemo(
    () =>
      following
        ? {
            ...following.base.plan,
            ...(actual
              ? { takeHome: actual.takeHome, expenses: actual.expenses }
              : {}),
          }
        : manual,
    [following, actual, manual],
  );
  const goals = following?.base.goals ?? manualGoals;
  const name = following?.base.name ?? manualName;
  const detach = () => {
    if (!following) return;
    edit(plan);
    setGoals(goals);
    setCalendar(calendar);
    rename(name);
    pause(true);
    freeze(null);
    branch(undefined);
    link(null);
    retain(actual?.observations);
  };
  const [loading, load] = useState(false);
  const key = storage + currency,
    version = rows[0]?.revision ?? 0;
  const request = useRef({ body: "", id: "" });
  const message = (e: unknown) =>
    notify(e instanceof Error ? e.message : "Could not load data");
  // A failed account read must never make example goals eligible for a private save.
  const [goalState, goalStatus] = useState<
    "pending" | "ready" | "sample" | "stale"
  >(offline ? "ready" : "pending");
  const [historyState, historyStatus] = useState<
    "pending" | "ready" | "failed"
  >("pending");
  const [conflict, setConflict] = useState(false);
  const reads = useRef({ goals: 0, history: 0 });
  const refresh = useCallback(async () => {
    const token = ++reads.current.goals;
    load(true);
    try {
      const facts =
        offline ?? (await api<GoalInput[]>("goals?currency=" + currency));
      if (token !== reads.current.goals) return;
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
      freeze(null);
      goalStatus("ready");
    } catch {
      if (token !== reads.current.goals) return;
      setGoals(
        (previous) =>
          previous ?? [
            {
              id: "0",
              name: "Travel",
              target: "4800",
              saved: "1200",
              due_month: "2027-08",
            },
            {
              id: "1",
              name: "Home deposit",
              target: "50000",
              saved: "15000",
              due_month: "2031-12",
            },
          ],
      );
      goalStatus((previous) =>
        previous === "pending" || previous === "sample" ? "sample" : "stale",
      );
    } finally {
      if (token === reads.current.goals) load(false);
    }
  }, [offline, currency]);
  const history = useCallback(
    async (before?: number) => {
      const token = ++reads.current.history;
      historyStatus("pending");
      try {
        const found = offline
          ? localRows(key)
          : await api<Revision[]>(
              "goals/versions?currency=" +
                currency +
                (before ? "&before=" + before : ""),
            );
        if (token !== reads.current.history) return;
        list((old) =>
          before
            ? [
                ...old,
                ...found.filter(
                  (x) => !old.some((y) => x.revision === y.revision),
                ),
              ]
            : found,
        );
        if (!before) setConflict(false);
        historyStatus("ready");
      } catch {
        if (token === reads.current.history) historyStatus("failed");
      }
    },
    [offline, key, currency],
  );
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void refresh();
      void history();
    });
    const current = reads.current;
    return () => {
      cancelAnimationFrame(frame);
      current.goals++;
      current.history++;
    };
  }, [refresh, history]);
  const accountReady =
    !conflict && goalState === "ready" && historyState === "ready";
  const planning = [0, 1, 2, 3, 4, 9, 12, 18].includes(tab);
  useEffect(() => {
    document.title = tabs[tab] + " · MyFinance";
  }, [tab]);
  useEffect(() => {
    if (!goalsDirty && !busy) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [goalsDirty, busy]);
  const valid = wealthInput.safeParse(plan).success && goals !== null;
  const r = useMemo(
    () => (valid ? solveWealth(plan, goals ?? []) : null),
    [plan, goals, valid],
  );
  const apply = (p: Partial<WealthInput>) => {
    if (following) {
      setGoals(goals);
      setCalendar(calendar);
      rename(name);
      freeze(null);
      branch(undefined);
      pause(true);
    }
    edit({ ...plan, ...p });
    reset((k) => k + 1);
    go(0);
  };
  const save = async () => {
    if (
      !valid ||
      !goals ||
      goalsDirty ||
      busy ||
      !accountReady ||
      loading ||
      following?.demo ||
      following?.error
    )
      return;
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
        basedOn: following ? undefined : base,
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
      if (e instanceof RequestError && e.status === 409) {
        setConflict(true);
        notify("");
      } else message(e);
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
  const recent = rows.find((x) => !x.archived);
  function restore(x: Revision) {
    if (
      !confirm(
        "Replace the current draft with a copy of " +
          x.payload.name +
          " v" +
          x.revision +
          "? Unsaved planner changes will be lost.",
      )
    )
      return;
    link(null);
    retain(x.payload.observations);
    setGoals(x.payload.goals);
    setCalendar(x.payload.calendar ?? example(x.payload.plan.start));
    branch(x.revision);
    freeze(x.revision);
    rename(x.payload.name);
    apply(x.payload.plan);
    notify("Reopened v" + x.revision + " as a draft.");
  }
  const actuals = observed.filter((x) => x.count > 0);
  const mean = (k: "income" | "expenses") =>
    decimal(monthlyMean(actuals, k) ?? 0n);
  return (
    <div className="mx studio" data-scheme={dark ? "dark" : "light"}>
      <a
        className="skip-workspace"
        href="#workspace"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("workspace")?.focus();
        }}
      >
        Skip to workspace
      </a>
      <header className="app-bar">
        <button
          className="wordmark"
          onClick={() => go(11)}
          aria-label="MyFinance overview"
        >
          <svg
            width="31"
            height="31"
            viewBox="0 0 36 36"
            fill="none"
            aria-hidden="true"
          >
            <path fill="#3359e4" d="M2 27V14L14 2v13L2 27Zm10 6V20L24 8v13L12 33Z"/>
            <path fill="#7e9ffe" d="M22 34V25L34 13v9L22 34Z"/>
          </svg>
          MyFinance
        </button>
        <div className="bar-actions">
          <Jump tabs={tabs} go={go} offline={!!offline} />
          <div className="bar-tools">
            <button
              className="bar-ask"
              onClick={() => go(17)}
              aria-label="Monthly review"
            >
              <MessageCircle size={16} />
              <span>Monthly review</span>
            </button>
            {!offline && (
              <a
                className="bar-trade"
                aria-label="Paper terminal"
                href="/terminal/index.html"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>
                  <span className="prefix">Paper </span>terminal
                </span>{" "}
                <ArrowUpRight size={16} />
              </a>
            )}
            <button
              aria-label={dark ? "Use light theme" : "Use dark theme"}
              title={dark ? "Light theme" : "Dark theme"}
              className="bar-mode"
              onClick={switchMode}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </div>
      </header>
      <div className="mx-shell">
        <Navigation
          tab={tab}
          go={go}
          offline={!!offline}
          caption={
            (offline ? "Offline" : "Private") +
            " · " +
            currency +
            " · " +
            (frozen !== null ? "Goals v" + frozen : "Scenario")
          }
        />
        <main
          className="mx-body"
          id="workspace"
          aria-label={tabs[tab]}
          tabIndex={-1}
          data-page={tab}
        >
          {tab !== 11 && tab !== 14 && (
            <h1 className="page-label">{tabs[tab]}</h1>
          )}
          <SectionLinks tab={tab} go={go} offline={!!offline} />
          <div
            hidden={![0, 1, 2, 3, 4, 9, 12, 18].includes(tab)}
            className="mx-row mx-toolbar"
            data-view={tab}
          >
            <div className="mx-row">
              <b>
                {tab === 0
                  ? "Financial plan"
                  : tab === 18
                    ? "Savings goals"
                    : tabs[tab]}
              </b>
              <small>
                {currency} ·{" "}
                {r
                  ? "Through " +
                    new Date(r.end + "-01T00:00:00Z").toLocaleDateString(
                      "en-CA",
                      { timeZone: "UTC", month: "short", year: "numeric" },
                    )
                  : "Check plan fields"}
              </small>
            </div>
            <div className="mx-row">
              <input
                aria-label="Scenario name"
                name="scenario"
                autoComplete="off"
                maxLength={60}
                value={name}
                onChange={(e) => {
                  detach();
                  rename(e.target.value);
                }}
              />
              <button
                disabled={
                  !accountReady ||
                  !valid ||
                  goalsDirty ||
                  !!following?.demo ||
                  !!following?.error ||
                  !name.trim() ||
                  busy ||
                  loading ||
                  !timing.safeParse(calendar).success
                }
                className="mx-go"
                onClick={save}
              >
                {busy ? "Saving…" : "Save plan"}
              </button>
            </div>
          </div>
          {planning &&
            (goalState === "sample" ||
              goalState === "stale" ||
              historyState === "failed") && (
              <div className="account-notice" role="status">
                <span>
                  {goalState === "sample"
                    ? "Example goals · Private goals unavailable. Saving is paused."
                    : goalState === "stale"
                      ? "Goal refresh failed. Your draft is unchanged. Saving is paused."
                      : "History unavailable. Saving is paused until versions reload."}
                </span>
                <button
                  disabled={loading || busy || historyState === "pending"}
                  onClick={() => {
                    if (goalState !== "ready") {
                      if (
                        !window.confirm(
                          "Reload your account goals? This replaces the goals in this draft.",
                        )
                      )
                        return;
                      void refresh();
                    }
                    void history();
                  }}
                >
                  Retry
                </button>
              </div>
            )}
          {planning && conflict && historyState !== "failed" && (
            <div className="account-notice" role="alert">
              <span>
                Another version was saved. Your draft is intact. Check the
                latest version before saving again.
              </span>
              <button
                disabled={historyState === "pending"}
                onClick={() => {
                  go(9);
                  void history();
                }}
              >
                {historyState === "pending" ? "Loading…" : "Review versions"}
              </button>
            </div>
          )}
          {tab === 2 && !offline && (
            <a className="pay-link" href="/payday/index.html">
              Moving for work? Compare on-time and delayed pay over 8 weeks ↗
            </a>
          )}
          {goalsDirty && planning && (
            <div role="status" className="plan-note">
              <span>Apply or discard goal edits before saving.</span>
              {tab !== 18 && (
                <button onClick={() => go(18)}>Review goals</button>
              )}
            </div>
          )}
          {!timing.safeParse(calendar).success && (
            <p role="alert">
              Fix dates and amounts in Cash calendar before saving.
            </p>
          )}
          {seen.includes(15) && (
            <div hidden={tab !== 15}>
              <Suspense fallback={<p role="status">Loading workspace…</p>}>
                <Markets
                  initial="AAPL"
                  active={tab === 15}
                  ticket={(t) => {
                    restart((x) => ({ ...x, options: x.options + 1 }));
                    setContract({ ...t });
                    go(7);
                  }}
                  bars={(x, i) => {
                    if (i === 10) {
                      if (
                        seen.includes(10) &&
                        !confirm(
                          "Start a fresh replay? This replaces the open paper journal.",
                        )
                      )
                        return;
                      restart((m) => ({ ...m, desk: m.desk + 1 }));
                      setDeskBars(x);
                    } else {
                      if (
                        seen.includes(6) &&
                        !confirm("Start a fresh backtest with these prices?")
                      )
                        return;
                      restart((m) => ({ ...m, lab: m.lab + 1 }));
                      setMarketBars(x);
                    }
                    go(i);
                  }}
                />
              </Suspense>
            </div>
          )}
          {tab === 11 && rows.length > 0 && (
            <div className="cloud">
              {recent && (
                <button
                  className="mx-go"
                  disabled={loading}
                  onClick={() => restore(recent)}
                >
                  Resume {recent.payload.name} · v{recent.revision}
                </button>
              )}
              <button onClick={() => go(9)}>
                Open saved plans · {version}
              </button>
              <small>
                Use History to restore a saved budget. New drafts start with
                example assumptions.
              </small>
            </div>
          )}
          {flow && currency === "CAD" && tab !== 16 && (
            <div className="mx-panel bank-flow" role="status">
              <div className="mx-row">
                <div>
                  <small>
                    {flow.demo ? "Example · " : ""}
                    {detached
                      ? "Manual draft · bank updates paused for this session"
                      : actual
                        ? "Following posted activity"
                        : "Bank updates on hold"}
                  </small>
                  {following && (
                    <p>
                      {actual
                        ? fmt(actual.takeHome) +
                          " in · " +
                          fmt(actual.expenses) +
                          " out · " +
                          fmt(actual.net) +
                          " left per month"
                        : flow.error + " Showing the original assumptions."}
                    </p>
                  )}
                </div>
                <div className="mx-choice">
                  <button onClick={() => go(16)}>Review ledger</button>
                  {detached ? (
                    <button onClick={() => pause(false)}>
                      Resume linked plan
                    </button>
                  ) : (
                    <button onClick={detach}>Edit a copy</button>
                  )}
                </div>
              </div>
            </div>
          )}
          {seen.includes(17) && (
            <div hidden={tab !== 17}>
              <Suspense fallback={<p>Reading your plan…</p>}>
                {r && goals ? (
                  <Review
                    key={currency}
                    plan={plan}
                    goals={goals}
                    observed={observed}
                    sheet={following ? null : worksheet}
                    go={go}
                    apply={apply}
                    source={
                      following
                        ? "Bank-linked plan"
                        : worksheet
                          ? "Worksheet plan"
                          : JSON.stringify(plan) ===
                              JSON.stringify(sample(currency, start))
                            ? "Example budget"
                            : "Current plan"
                    }
                  />
                ) : (
                  <button onClick={() => go(0)}>
                    Check plan inputs and goals
                  </button>
                )}
              </Suspense>
            </div>
          )}
          {tab === 11 && !r && goals && (
            <p role="alert">
              Review the plan amounts and dates to see a forecast.{" "}
              <button onClick={() => go(0)}>Edit plan</button>
            </p>
          )}
          {tab === 11 && r && goals && (
            <Dashboard
              activity={activity}
              bank={!!linkedBook}
              view={
                view ??
                (!linkedBook &&
                activity.label === "Example statement" &&
                (frozen !== null ||
                  !!savedTotals ||
                  !!worksheet ||
                  JSON.stringify(plan) !==
                    JSON.stringify(sample(currency, start)))
                  ? "Forecast"
                  : "Activity")
              }
              changeView={changeView}
              source={
                following
                  ? actual
                    ? "Bank activity"
                    : "Linked assumptions"
                  : frozen !== null
                    ? "Saved goals · v" + frozen
                    : worksheet
                      ? "Statement applied"
                      : JSON.stringify(plan) ===
                          JSON.stringify(sample(currency, start))
                        ? "Example budget"
                        : "Draft budget"
              }
              adjustIncome={(takeHome) => apply({ takeHome })}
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
          {(!offline || seen.includes(16)) && (
            <div hidden={tab !== 16}>
              <BankSync
                base={
                  valid &&
                  goalState === "ready" &&
                  goals &&
                  currency === "CAD" &&
                  name.trim() &&
                  timing.safeParse(calendar).success
                    ? { plan, goals, name, calendar }
                    : undefined
                }
                onFlow={receive}
                openPlan={() => {
                  changeView("Forecast");
                  go(11);
                }}
                send={(csv) => {
                  if (currency !== "CAD") {
                    alert("Switch to CAD before reviewing your bank ledger.");
                    return;
                  }
                  if (
                    seen.includes(14) &&
                    !confirm(
                      "Replace the current Spending draft and its rules and limits? Your saved copy stays unchanged.",
                    )
                  )
                    return;
                  inject((old) => ({
                    text: csv,
                    version: (old?.version ?? 0) + 1,
                  }));
                  go(14);
                }}
              />
            </div>
          )}
          {seen.includes(14) && (
            <div hidden={tab !== 14}>
              <Suspense fallback={<p role="status">Loading workspace…</p>}>
                <Spending
                  onSheet={onSheet}
                  key={synced?.version ?? 0}
                  initialText={synced?.text}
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
                    retain(undefined);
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
              </Suspense>
            </div>
          )}
          {tab === 13 && !offline && <Storage />}
          {notice && (
            <div role="status" className="plan-note">
              <span>{notice}</span>
              <button onClick={() => notify("")}>Dismiss</button>
            </div>
          )}
          {tab === 11 && !goals && (
            <div className="loading-plan" role="status">
              <h1>Overview</h1>
              <p>Loading your plan…</p>
              <div className="overview-grid" aria-hidden="true">
                <div className="surface" />
                <div className="surface" />
              </div>
            </div>
          )}
          {((!goals && tab !== 11) || frozen !== null) && (
            <div className="mx-row">
              <p>
                {goals
                  ? "Replaying stored goal amounts."
                  : "Waiting for goal data."}
              </p>
              <button
                disabled={loading}
                onClick={() => {
                  detach();
                  void refresh();
                }}
              >
                {offline ? "Reset goals" : "Refresh goals"}
              </button>
            </div>
          )}
          <div hidden={tab !== 18}>
            {goals && (
              <Goals
                key={JSON.stringify(goals)}
                data={goals}
                onDirty={setGoalsDirty}
                start={plan.start}
                save={(updated) => {
                  detach();
                  setCalendar((old) => ({
                    ...old,
                    funding: old.funding?.filter((f) =>
                      updated.some((g) => g.id === f.id),
                    ),
                  }));
                  setGoals(updated);
                  freeze(null);
                  notify("Goals applied. Save the plan to keep them.");
                }}
              />
            )}
          </div>
          <div hidden={tab !== 0}>
            {plan.start !== calendar.start.slice(0, 7) && (
              <p>
                Calendar starts in {calendar.start.slice(0, 7)}. Verify its
                opening dates independently.
              </p>
            )}
            {savedTotals && savedTotals.length > 0 && (
              <p>
                Using saved monthly totals. Raw transactions require a separate
                statement import.{" "}
                <button onClick={() => retain(undefined)}>
                  Unlink saved totals
                </button>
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
            {goals && (
              <Wealth
                key={
                  epoch + "-" + (following ? JSON.stringify(plan) : "manual")
                }
                initial={plan}
                go={go}
                computed={r}
                changed={(p) => {
                  detach();
                  edit(p);
                }}
                currency={currency}
                start={start}
              />
            )}
          </div>
          {tab === 1 && r && <Limits p={plan} goals={goals!} apply={apply} />}
          {seen.includes(2) && (
            <div hidden={tab !== 2}>
              <Suspense fallback={<p role="status">Loading workspace…</p>}>
                <Calendar
                  ledger={following?.book}
                  localRows={
                    linkedBook
                      ? activity.sheet?.rows
                      : draft && !draft.example
                        ? draft.sheet?.rows
                        : worksheet?.rows
                  }
                  goals={goals ?? []}
                  currency={offline ? undefined : currency}
                  key={epoch + "-" + (base ?? 0)}
                  v={calendar}
                  set={(v) => {
                    detach();
                    setCalendar(v);
                  }}
                />
              </Suspense>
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
                goals={goals ?? []}
                remote={!offline}
                key={JSON.stringify([plan, goals])}
                p={plan}
                r={r}
              />
            </div>
          )}
          {goals && !r && [1, 3, 4].includes(tab) && (
            <p>Complete the Plan fields first.</p>
          )}
          {seen.includes(5) && (
            <div hidden={tab !== 5}>
              <Suspense fallback={<p role="status">Loading analysis…</p>}>
                <Portfolio apply={(invested) => apply({ invested })} />
              </Suspense>
            </div>
          )}
          {seen.includes(6) && (
            <div hidden={tab !== 6}>
              <Suspense fallback={<p role="status">Loading analysis…</p>}>
                <Lab key={restarts.lab} initial={marketBars} />
              </Suspense>
            </div>
          )}
          {seen.includes(7) && (
            <div hidden={tab !== 7}>
              <Suspense fallback={<p role="status">Loading analysis…</p>}>
                <Options key={restarts.options} initial={contract} />
              </Suspense>
            </div>
          )}
          {seen.includes(8) && (
            <div hidden={tab !== 8}>
              <Suspense fallback={<p role="status">Loading workspace…</p>}>
                <Monitor offline={!!offline} />
              </Suspense>
            </div>
          )}
          {seen.includes(10) && (
            <div hidden={tab !== 10}>
              <Suspense fallback={<p role="status">Loading workspace…</p>}>
                <Desk key={restarts.desk} initial={deskBars} />
              </Suspense>
            </div>
          )}
          {tab === 9 && (
            <>
              <h2 className="page-label">Scenario history</h2>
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
                        link(null);
                        retain(z.observations);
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
              {historyState === "ready" && !rows.length && (
                <section className="surface first-version">
                  <h3>No saved scenarios yet.</h3>
                  <p>
                    Adjust your monthly spending, then save the plan to compare
                    two versions side by side.
                  </p>
                  <button onClick={() => go(0)}>Open plan</button>
                </section>
              )}
              {historyState === "ready" &&
                !archived &&
                rows.length > 0 &&
                !recent && (
                  <p>
                    All versions are archived. Choose Include archived to see
                    them.
                  </p>
                )}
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
                      <button onClick={() => restore(x)} disabled={loading}>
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
          <a className="mobile-demo" href="/demo">
            Fictional demo ↗
          </a>
          <footer hidden={tab === 15 || tab === 16 || (!goals && tab === 11)}>
            Planning estimates · {currency} · No transactions executed · Save
            plan includes the plan, goals, calendar and monthly totals. Other
            tools are temporary.
          </footer>
        </main>
      </div>
    </div>
  );
}
