"use client";
import { useState, useMemo, useRef } from "react";
import { api } from "@/lib/client-api";
import type { GoalInput } from "@/lib/goal-plan";
import {
  allocations,
  recurring,
  timeline,
  type Timeline,
} from "@/lib/timeline";
import { attempt, Grid, Metrics, Plot, download, fmt } from "./instruments";
import { openingAudit, reconcileCalendar } from "@/lib/close";
import { todayCanada } from "@/lib/live-budget";
import type { Book } from "@/lib/bank";
const statementDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
type Event = Timeline["events"][number];
export default function Calendar({
  v,
  goals,
  set,
  localRows,
  currency,
  ledger,
}: {
  ledger?: Book;
  v: Timeline;
  goals: GoalInput[];
  localRows?: Parameters<typeof recurring>[0];
  currency?: string;
  set: (p: Timeline) => void;
}) {
  const [selected, select] = useState(0),
    [draft, change] = useState<Event>({
      name: "",
      date: v.start,
      amount: "",
      from: 0,
      to: null,
      delay: 0,
      every: "Once",
    }),
    [editing, edit] = useState<number | null>(null);
  const patch = (p: Partial<Timeline>) => set({ ...v, ...p });
  const result = useMemo(() => attempt(() => timeline(v)), [v]);
  const [lag, setLag] = useState(7);
  const delayed = useMemo(() => attempt(() => timeline(v, lag)), [v, lag]);
  const a = result.ok ? result.data : null;
  const at = Math.min(selected, v.accounts.length - 1);
  const update = (p: Partial<Event>) => change({ ...draft, ...p });
  const reset = () => {
    edit(null);
    change({
      name: "",
      amount: "",
      date: v.start,
      every: "Once",
      from: 0,
      to: null,
      delay: 0,
    });
  };
  const [matches, suggest] = useState<ReturnType<typeof recurring>>([]);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [feedback, message] = useState("");
  const review = async () => {
    try {
      const rows =
        localRows?.slice(0, 100) ??
        (await api<Parameters<typeof recurring>[0]>(
          "transactions?currency=" + currency + "&limit=100",
        ));
      const items = recurring(rows, v.start).filter(
        (x) =>
          !v.events.some(
            (y) =>
              y.name.toLowerCase() === x.name.toLowerCase() &&
              Number(x.amount) === Number(y.amount) &&
              x.every === y.every,
          ),
      );
      setIgnored([]);
      suggest(items);
      message(
        items.length +
          " new candidates across " +
          rows.length +
          " recent entries.",
      );
    } catch {
      message("Cannot load posted entries. Try again later.");
    }
  };
  const schedule = useRef<HTMLHeadingElement>(null);
  const [closed, chooseClosed] = useState("");
  const [error, fail] = useState("");
  return (
    <>
      <h2>Upcoming payments</h2>
      <p>
        Confirm opening balances on the start date. Same-day debits go first.
        Transfers in transit are unavailable. Amounts already in flight on day
        one need an explicit incoming entry.
      </p>
      {a && delayed.ok && (
        <section className="delay-study" aria-label="Deposit stress test">
          <div>
            <small>Cash calendar · {v.days} days · {currency}</small>
            <h3>What if deposits arrive late?</h3>
            <p>Shift incoming payments after business-day adjustments. Bills, transfers and saved dates stay fixed.</p>
            <div className="lag-buttons" role="group" aria-label="Delay incoming deposits">
              {[0, 3, 7, 14].map(n => <button key={n} type="button"
                aria-pressed={n === lag} onClick={() => setLag(n)}>{n ? "+" + n + " days" : "On time"}</button>)}
            </div>
          </div>
          <div className="lag-result" role="status">
            <small>Opening cash needed above plan</small>
            <strong>{fmt(delayed.data.needed)}</strong>
            <p>On time {fmt(a.needed)} · {delayed.data.first ? "First breach " + delayed.data.first : "No reserve breach"}</p>
            <p>Closing cash {fmt(delayed.data.daily.at(-1)!.total)}. Deposits past the last day are excluded.</p>
          </div>
        </section>
      )}
      {ledger && a && (
        <details>
          <summary>Compare scheduled payments with linked activity</summary>
          <p>
            Account names must match. Opening balances use an adjacent
            reconciled statement. Only unambiguous exact matches are marked as
            paid. Similar names, different amounts or posting dates within three
            days require review. Your ledger and schedule are unchanged.
          </p>
          <Grid
            head={["Account", "Opening balance check"]}
            rows={openingAudit(v, ledger).map((x) => [x.name, x.state])}
          />
          <Grid
            head={[
              "Due",
              "Account",
              "Payment",
              "Planned",
              "Posted",
              "Difference",
              "Status",
            ]}
            rows={reconcileCalendar(v, ledger, todayCanada()).map((x) => [
              x.event.day,
              x.event.account,
              x.event.name,
              fmt(x.event.change),
              x.row?.day ?? "—",
              x.difference === null ? "—" : fmt(x.difference),
              x.status,
            ])}
          />
        </details>
      )}
      {a && goals.length > 0 && (
        <details>
          <summary>Goal funding · assign cash by priority</summary>
          <p>
            Choose where each goal could draw from. Only the lowest cash balance
            above each buffer over {v.days} days is available. Higher priorities
            go first, then earlier deadlines. Exclude money already recorded as
            saved or invested from these accounts. This preview leaves your
            balances and the long-term target unchanged.
          </p>
          {allocations(v, goals).map(
            ({ goal: g, source, priority, reserved, left }) => {
              const updateRule = (n: number, i: number) =>
                patch({
                  funding: [
                    ...(v.funding ?? []).filter(
                      (x) => x.id !== g.id && goals.some((y) => y.id === x.id),
                    ),
                    { id: g.id, priority: n, source: i },
                  ],
                });
              return (
                <div className="mx-panel" key={g.id}>
                  <div className="mx-title">
                    <h3>{g.name}</h3>
                    <small>Due {g.due_month}</small>
                  </div>
                  <div className="mx-fields">
                    <label>
                      Priority
                      <select
                        aria-label={g.name + " priority"}
                        value={priority}
                        onChange={(e) => updateRule(+e.target.value, source)}
                      >
                        <option value={1}>High</option>
                        <option value={2}>Standard</option>
                        <option value={3}>Low</option>
                      </select>
                    </label>
                    <label>
                      Funding account
                      <select
                        aria-label={g.name + " funding account"}
                        value={source}
                        onChange={(e) => updateRule(priority, +e.target.value)}
                      >
                        <option value={-1}>Unassigned</option>
                        {v.accounts.map((x, i) => (
                          <option value={i} key={i}>
                            {x.name} #{i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <p>
                    {fmt(reserved)} available · {fmt(left)} still needed
                  </p>
                </div>
              );
            },
          )}
        </details>
      )}
      {(currency || localRows) && (
        <details>
          <summary>Review recurring payments</summary>
          <p>
            {localRows ? "Local statement. " : "Connected accounts. "}We look for three similar charges from one merchant on the same account in your last 100 entries. Review the account and date before adding a draft.
          </p>
          <button onClick={review}>Find recurring bills</button>
          <p role="status">{feedback}</p>
          {matches.map((x) => (
            <div key={x.id} className="mx-panel mx-row" style={{ marginBlock: 12 }}>
              <div style={{ flex: "1 1 16rem", minWidth: 0, overflowWrap: "anywhere" }}>
                <b>
                  {x.name} · {fmt(-Number(x.amount))}
                </b>
                {ignored.includes(x.id) ? (
                  <p>Ignored for this review</p>
                ) : (
                  <>
                    <p>
                      {x.every} · estimated {statementDay.format(Date.parse(x.date))}
                    </p>
                    {x.high > x.low && (
                      <p>
                        Variable bill · {fmt(x.low)} to {fmt(x.high)}. The draft
                        uses the latest amount.
                      </p>
                    )}
                    <details>
                      <summary>Why this bill?</summary>
                      <p>Three regular payments. The largest is within 20% of the smallest.</p>
                      <ul>
                        {x.evidence.map((row) => (
                          <li key={row.date}>
                            {statementDay.format(Date.parse(row.date))} · {fmt(-Number(row.amount))}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </>
                )}
              </div>
              {!ignored.includes(x.id) && (
                <button
                  onClick={() => {
                    change({
                      name: x.name,
                      from: 0,
                      to: null,
                      date: x.date,
                      every: x.every,
                      amount: x.amount,
                      delay: 0,
                    });
                    edit(null);
                    suggest(matches.filter((y) => y.id !== x.id));
                    message("Review the draft in Schedule below.");
                    schedule.current?.focus({ preventScroll: true });
                    schedule.current?.scrollIntoView({ block: "start" });
                  }}
                >
                  Review draft
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setIgnored((ids) =>
                    ids.includes(x.id)
                      ? ids.filter((id) => id !== x.id)
                      : [...ids, x.id],
                  )
                }
              >
                {ignored.includes(x.id) ? "Undo ignore" : "Ignore"}
              </button>
            </div>
          ))}
        </details>
      )}
      <div className="mx-panel">
        <div className="mx-row">
          <label>
            First day
            <input
              type="date"
              value={v.start}
              onChange={(e) => patch({ start: e.target.value })}
            />
          </label>
          {[30, 90, 365].map((n) => (
            <button
              key={n}
              aria-pressed={v.days === n}
              onClick={() => patch({ days: n as Timeline["days"] })}
            >
              {n} days
            </button>
          ))}
          <button
            disabled={v.accounts.length >= 6}
            onClick={() =>
              patch({
                accounts: [
                  ...v.accounts,
                  {
                    name: "Account " + (v.accounts.length + 1),
                    balance: "0",
                    buffer: "0",
                    asOf: v.start,
                  },
                ],
              })
            }
          >
            + Account
          </button>
        </div>
        {v.accounts.map((x, i) => (
          <div key={i} className="mx-fields">
            {(["name", "balance", "buffer", "asOf"] as const).map((k, j) => (
              <label key={k}>
                {["Account", "Opening cash", "Reserve", "Balance date"][j]}
                <input
                  type={k === "asOf" ? "date" : "text"}
                  value={x[k]}
                  onChange={(e) =>
                    patch({
                      accounts: v.accounts.map((y, m) =>
                        m === i ? { ...y, [k]: e.target.value } : y,
                      ),
                    })
                  }
                />
              </label>
            ))}
            {i > 0 &&
              i === v.accounts.length - 1 &&
              !v.events.some((x) => x.from === i || x.to === i) && (
                <button
                  onClick={() => {
                    patch({
                      accounts: v.accounts.slice(0, -1),
                      funding: v.funding?.filter((x) => x.source !== i),
                    });
                    reset();
                  }}
                >
                  Remove account
                </button>
              )}
          </div>
        ))}
        {v.accounts.some((x) => x.asOf !== v.start) && (
          <button
            onClick={() =>
              patch({
                accounts: v.accounts.map((x) => ({ ...x, asOf: v.start })),
              })
            }
          >
            I verified these opening balances
          </button>
        )}
      </div>
      {a ? (
        <>
          <Metrics
            rows={[
              ["First reserve breach", a.first ?? "None"],
              ["Additional opening cash", fmt(a.needed)],
              ["Closing cash", fmt(a.daily.at(-1)!.total)],
              ["In transit at end", fmt(a.inTransit)],
            ]}
          />
          <div className="mx-panel">
            <div className="mx-choice">
              {v.accounts.map((x, i) => (
                <button
                  key={i}
                  aria-pressed={at === i}
                  onClick={() => select(i)}
                >
                  {x.name}
                </button>
              ))}
            </div>
            <Plot
              labels={a.daily.map((x) => x.day)}
              series={[
                {
                  name: "Day close",
                  values: a.daily.map((x) => Number(x.balances[at])),
                },
                {
                  name: "Reserve",
                  values: a.daily.map(() => Number(v.accounts[at].buffer)),
                },
              ]}
            />
            <p>
              The line shows daily closes. The lowest balance includes intraday
              debits before pay arrives.
            </p>
            <Grid
              head={[
                "Account",
                "Lowest",
                "Above reserve",
                "First breach",
                "Closing",
              ]}
              rows={a.accounts.map((x) => [
                x.name,
                fmt(x.low),
                fmt(x.free),
                x.first || "—",
                fmt(x.closing),
              ])}
            />
            <details>
              <summary>Daily balances</summary>
              <Grid
                head={[
                  "Date",
                  ...v.accounts.map((x, i) => x.name + " #" + (i + 1)),
                ]}
                rows={a.daily.map((x) => [x.day, ...x.balances.map(fmt)])}
              />
            </details>
          </div>
        </>
      ) : (
        <p role="alert">
          {!result.ok &&
            (result.message.startsWith("Confirm")
              ? result.message
              : "Check all dates, names and amounts.")}
        </p>
      )}
      <div className="mx-panel">
        <h3 ref={schedule} tabIndex={-1} className="schedule-heading">
          Schedule
        </h3>
        <details>
          <summary>Payroll closures ({v.closures?.length ?? 0})</summary>
          <p>
            Enter employer holidays for paydays set to the preceding business
            day. Saturdays and Sundays are already skipped. Actual payroll rules
            vary. If a payment moves before this calendar, include it in opening
            cash.
          </p>
          <div className="mx-row">
            <input
              type="date"
              aria-label="Payroll closure"
              value={closed}
              onChange={(e) => chooseClosed(e.target.value)}
            />
            <button
              disabled={
                !closed ||
                (v.closures?.length ?? 0) >= 100 ||
                v.closures?.includes(closed)
              }
              onClick={() => {
                patch({ closures: [...(v.closures ?? []), closed].sort() });
                chooseClosed("");
              }}
            >
              Add closure
            </button>
          </div>
          <div className="mx-row">
            {(v.closures ?? []).map((day) => (
              <button
                key={day}
                onClick={() =>
                  patch({ closures: v.closures?.filter((d) => d !== day) })
                }
              >
                Remove {day}
              </button>
            ))}
          </div>
        </details>
        <Grid
          head={[
            "First date",
            "Description",
            "Account",
            "Amount",
            "Repeat",
            "Actions",
          ]}
          rows={v.events.map((x, i) => [
            x.date,
            x.name,
            v.accounts[x.from].name +
              (x.to !== null
                ? " → " + v.accounts[x.to].name + " +" + x.delay + "d"
                : ""),
            fmt(x.amount),
            x.every + (x.earlyPay ? " · earlier on closures" : ""),
            <div className="mx-row" key={i}>
              <button
                onClick={() => {
                  change(x);
                  edit(i);
                }}
              >
                Edit
              </button>
              <button
                onClick={() => {
                  patch({ events: v.events.filter((_, j) => i !== j) });
                  reset();
                }}
              >
                Remove
              </button>
            </div>,
          ])}
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const item = {
              ...draft,
              earlyPay:
                draft.to === null &&
                Number(draft.amount) > 0 &&
                !!draft.earlyPay,
              amount:
                draft.to !== null
                  ? "-" + draft.amount.replace(/^-/, "")
                  : draft.amount,
            };
            const next = {
              ...v,
              events:
                editing === null
                  ? [...v.events, item]
                  : v.events.map((x, i) => (editing === i ? item : x)),
            };
            const check = attempt(() => timeline(next));
            if (!check.ok)
              return fail(
                "Check balances, date and signed amount. Transfers need two different accounts.",
              );
            set(next);
            fail("");
            reset();
          }}
        >
          <div className="mx-fields">
            <label>
              Description
              <input
                required
                maxLength={60}
                placeholder="Tuition"
                value={draft.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
            <label>
              First occurrence
              <input
                required
                type="date"
                value={draft.date}
                onChange={(e) => update({ date: e.target.value })}
              />
            </label>
            <label>
              Signed amount
              <input
                required
                placeholder="-250"
                value={draft.amount}
                onChange={(e) => update({ amount: e.target.value })}
              />
            </label>
            <label>
              Source account
              <select
                value={draft.from}
                onChange={(e) => update({ from: Number(e.target.value) })}
              >
                {v.accounts.map((x, i) => (
                  <option key={i} value={i}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Type or destination
              <select
                value={draft.to ?? ""}
                onChange={(e) =>
                  update({
                    to: e.target.value === "" ? null : Number(e.target.value),
                  })
                }
              >
                <option value="">Payment or income</option>
                {v.accounts.map((x, i) => (
                  <option key={i} value={i}>
                    Transfer to {x.name}
                  </option>
                ))}
              </select>
            </label>
            {draft.to !== null && (
              <label>
                Settlement days
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={draft.delay}
                  onChange={(e) => update({ delay: Number(e.target.value) })}
                />
              </label>
            )}
            <label>
              Repeat
              <select
                value={draft.every}
                onChange={(e) =>
                  update({ every: e.target.value as Event["every"] })
                }
              >
                {["Once", "Weekly", "Biweekly", "Monthly", "Yearly"].map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          {draft.to === null && Number(draft.amount) > 0 && (
            <label>
              <input
                type="checkbox"
                checked={!!draft.earlyPay}
                onChange={(e) => update({ earlyPay: e.target.checked })}
              />{" "}
              Move pay to the preceding business day on weekends and payroll
              closures
            </label>
          )}
          <p>
            Use negative amounts for bills and positive amounts for income.
            Transfers always debit the source. Month-end payments clamp to the
            last day of shorter months.
          </p>
          <button className="mx-go">
            {editing === null ? "Add event" : "Update event"}
          </button>
          {editing !== null && (
            <button type="button" onClick={reset}>
              Cancel
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
      {a && (
        <details>
          <summary>Payment order · {a.logs.length} entries</summary>
          <Grid
            head={[
              "Day",
              "Event",
              "Account",
              "Change",
              "Balance",
              "Above reserve",
            ]}
            rows={a.logs.map((x) => [
              x.day,
              x.name,
              x.account,
              fmt(x.change),
              fmt(x.balance),
              fmt(x.gap),
            ])}
          />
          <button
            onClick={() => download("daily-cash.json", { inputs: v, ...a })}
          >
            Export calendar
          </button>
        </details>
      )}
    </>
  );
}
