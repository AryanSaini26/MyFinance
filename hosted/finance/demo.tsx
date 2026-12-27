"use client";
import { useState, useEffect } from "react";
import {
  replay,
  phases,
  planFor,
  stress,
  defaults,
  type Levers,
  type Household,
} from "@/lib/household";
import { fmt, Grid, download } from "./instruments";
import { cents, decimal } from "@/lib/goal-plan";

const scenes = ["Overview", "Bank activity", "Plan & stress", "Portfolio"];
const screenKeys = ["overview", "bank", "plan", "portfolio"];
const monthLabel = ["January", "February", "March"];
const labels = [
  "Opening month",
  "Membership increase",
  "Pending charge",
  "Card purchase posts",
  "Statement reconciled",
  "Same update delivered twice",
];
const details = [
  "Rent clears before payday. The month ends in surplus, but the chequing account dips below its $1,000 buffer.",
  "The gym charge rose from $20 to $28. A second $500 transfer brought savings to the emergency reserve target.",
  "The card hold hasn't posted. A duplicate fee and the old rent amount leave the bank statement out of balance.",
  "A $480 hold became a $520 grocery debit. The bank changed its transaction ID. Only one purchase counts.",
  "Rent increased $50 and a duplicate $35 fee disappeared. March now balances, so the planner includes it.",
  "The provider repeated its final batch. The balances, row count and forecast stayed the same.",
];
const date = (s: string) =>
  new Date(s + "T00:00:00Z").toLocaleDateString("en-CA", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
function Stats({ rows }: { rows: [string, string, string][] }) {
  return (
    <div className="dStats">
      {rows.map(([key, value, note]) => (
        <div key={key}>
          <span>{key}</span>
          <strong>{value}</strong>
          <small>{note}</small>
        </div>
      ))}
    </div>
  );
}
function Cash({ h }: { h: Household }) {
  const [cursor, setCursor] = useState<number | null>(null);
  const path = h.cashPath,
    at = cursor === null ? path.length - 1 : Math.min(cursor, path.length - 1);
  const top = Math.ceil(Math.max(...path.map((x) => x.cash)) / 1000) * 1000;
  const x = (i: number) => 54 + (i * 592) / (path.length - 1),
    y = (v: number) => 214 - (190 * v) / top;
  const line = path
    .map((q, i) => (i ? "L" : "M") + x(i) + "," + y(q.cash))
    .join(" ");
  return (
    <article className="dCash">
      <div className="dRow">
        <div>
          <small>Chequing balance</small>
          <h2>{fmt(path[at].cash)}</h2>
        </div>
        <span>{date(path[at].day)} · 2027</span>
      </div>
      <svg
        viewBox="0 0 664 242"
        role="img"
        aria-label={
          "Daily chequing balances. Lowest " +
          fmt(h.low.cash) +
          " on " +
          h.low.day
        }
      >
        <defs>
          <linearGradient id="jade" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#45dabc" stopOpacity=".32" />
            <stop offset="1" stopColor="#45dabc" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {[0, top / 2, top].map((v) => (
          <g key={v}>
            <text x="45" y={y(v) + 4} textAnchor="end">
              {v ? "$" + v / 1000 + "k" : "$0"}
            </text>
            <path d={"M54 " + y(v) + "H646"} stroke="#28414c" />
          </g>
        ))}
        <path d={line + " L646 214H54Z"} fill="url(#jade)" />
        <path
          d={line}
          stroke="#6bedd1"
          fill="none"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d={"M54 " + y(1000) + "H646"}
          strokeDasharray="6 5"
          stroke="#f7bc76"
        />
        <line
          x1={x(at)}
          x2={x(at)}
          y1="12"
          y2="214"
          stroke="#a0bbc9"
          strokeDasharray="3 4"
        />
        <circle
          cx={x(at)}
          cy={y(path[at].cash)}
          r="5"
          fill="#78ffdb"
          stroke="#072322"
          strokeWidth="2"
        />
        {path.map((q, i) =>
          q.day.endsWith("-01") ? (
            <text key={q.day} x={x(i)} y={236}>
              {date(q.day)}
            </text>
          ) : null,
        )}
        <text x={646} y="236" textAnchor="end">
          {date(h.end)}
        </text>
      </svg>
      <input
        type="range"
        min="0"
        max={path.length - 1}
        value={at}
        onChange={(e) => setCursor(Number(e.target.value))}
        aria-label="Inspect daily balance"
        aria-valuetext={date(path[at].day) + " " + fmt(path[at].cash)}
      />
      <div className="dRow">
        <small>Drag or use the arrow keys to inspect each day</small>
        <small className="gold">Dashed line · $1,000 buffer</small>
      </div>
      <details>
        <summary>Daily balances</summary>
        <Grid
          head={["Date", "Chequing", "Above buffer"]}
          rows={path.map((p) => [p.day, fmt(p.cash), fmt(p.cash - 1000)])}
        />
      </details>
    </article>
  );
}
function Ledger({ h }: { h: Household }) {
  const [q, find] = useState(""),
    [flag, limit] = useState(false);
  const ledger = h.book.rows.filter((r) =>
    [r.memo, r.account, r.category, r.day]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase().trim()),
  );
  return (
    <>
      <article>
        <h2>Match the closing balances</h2>
        <p>
          {monthLabel[h.m]} · Opening balance plus posted entries. Pending holds
          stay outside both totals.
        </p>
        <Grid
          head={["Account", "Opening", "Calculated", "Statement", "Difference"]}
          rows={h.checks.map((r) => [
            r.account,
            fmt(r.opening),
            fmt(r.expected),
            fmt(r.closing),
            <span key={r.account} className={+r.difference ? "gold" : "jade"}>
              {+r.difference ? fmt(r.difference) : "Balanced"}
            </span>,
          ])}
        />
        <p>
          Broker deposits track contributions only. The portfolio already
          includes them.
        </p>
      </article>
      <article>
        <div className="dRow">
          <h2>Scheduled bills & pay</h2>
          <label>
            <input
              type="checkbox"
              checked={flag}
              onChange={(e) => limit(e.target.checked)}
            />{" "}
            Exceptions only
          </label>
        </div>
        <p>
          Pay moves to the preceding business day on weekends and the fictional
          office closure on March 19. A change in amount, date or merchant needs
          review.
        </p>
        <Grid
          head={["Due", "Expected", "Amount", "Posted", "Actual", "Status"]}
          rows={h.schedule
            .filter((x) => !flag || x.status !== "Matched")
            .map((x) => [
              date(x.event.day),
              x.event.name,
              fmt(x.event.change),
              x.row ? date(x.row.day) : "—",
              x.row ? fmt(x.row.amount) : "—",
              <span
                key={x.event.day + x.event.name}
                className={x.status === "Matched" ? "jade" : "gold"}
              >
                {x.status}
              </span>,
            ])}
        />
      </article>
      <article>
        <div className="dRow">
          <h2>Transaction history</h2>
          <input
            type="search"
            placeholder="Search by merchant, e.g. rent…"
            name="merchant"
            autoComplete="off"
            aria-label="Search transactions"
            value={q}
            onChange={(e) => find(e.target.value)}
          />
        </div>
        <p>
          {ledger.length} entries · Paired transfers count in account balances
          and stay out of spending.
        </p>
        <Grid
          head={["Posted", "Merchant", "Account", "Treatment", "CAD"]}
          rows={ledger.map((r) => [
            r.day,
            r.memo,
            r.account,
            r.pending ? "Hold" : r.paired ? "Transfer" : r.category,
            fmt(r.amount),
          ])}
        />
      </article>
    </>
  );
}
function Range({
  name,
  v,
  min,
  max,
  step,
  change,
}: {
  name: string;
  v: number;
  min: number;
  max: number;
  step: number;
  change: (n: number) => void;
}) {
  return (
    <label className="dRange">
      <span className="dRow">
        {name}
        <b>{name === "Years" ? v : fmt(v)}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => change(Number(e.target.value))}
      />
    </label>
  );
}
function Plan({
  h,
  v,
  patch,
}: {
  h: Household;
  v: Levers;
  patch: (p: Partial<Levers>) => void;
}) {
  const { r, p, gross } = planFor(h, v),
    test = stress(h, v);
  return (
    <>
      <div className="dTwo">
        <article>
          <div className="dRow">
            <h2>Work back from a goal</h2>
            <button onClick={() => patch(defaults)}>Reset plan</button>
          </div>
          <Range
            name="Portfolio target"
            min={100000}
            max={5000000}
            step={50000}
            v={v.target}
            change={(target) => patch({ target })}
          />
          <Range
            name="Years"
            min={5}
            max={40}
            step={1}
            v={v.years}
            change={(years) => patch({ years })}
          />
          <Range
            name="Extra monthly take-home"
            min={0}
            max={3000}
            step={50}
            v={v.raise}
            change={(raise) => patch({ raise })}
          />
          <Range
            name="Monthly rent change"
            min={-600}
            max={1200}
            step={25}
            v={v.rent}
            change={(rent) => patch({ rent })}
          />
        </article>
        <article className="dAccent">
          <small>Required monthly take-home</small>
          <h2>{fmt(r.takeHome)}</h2>
          <p>
            {Number(r.gap) > 0
              ? fmt(r.gap) + " more needed each month"
              : fmt(-Number(r.gap)) + " monthly cushion"}{" "}
            · target by {r.end}
          </p>
          {[
            ["Modelled income", fmt(p.takeHome)],
            ["Spending", fmt(p.expenses)],
            ["Required saving", fmt(r.required)],
            ["Estimated gross salary", gross ? fmt(gross) : "Outside model"],
            [
              "Projected portfolio",
              r.projected ? fmt(r.projected) : "Cash shortfall",
            ],
          ].map(([k, val]) => (
            <div className="dRow dRule" key={k}>
              {k}
              <strong>{val}</strong>
            </div>
          ))}
          <small>
            5% annual growth, nominal CAD, no inflation. Gross uses the existing
            2026 Ontario employee estimate. No tax filing or investment advice.
          </small>
        </article>
      </div>
      <article>
        <h2>Combine setbacks</h2>
        <p>
          Try a delayed job start and a moving bill at the same time. The
          recovery amount is the smallest extra monthly cash inflow that
          prevents every shortfall and meets the target.
        </p>
        <div className="dOptions">
          {(
            [
              ["gap", "Two months without pay"],
              ["move", "$3,500 move in month three"],
              ["loss", "Two 20% market drops"],
            ] as const
          ).map(([k, title]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={v[k]}
                onChange={(e) => patch({ [k]: e.target.checked })}
              />
              {title}
            </label>
          ))}
        </div>
        <Stats
          rows={[
            [
              "First cash gap",
              test.hit.first || "None",
              "No investment withdrawals",
            ],
            [
              "Largest cash gap",
              fmt(test.hit.short),
              "Across the full horizon",
            ],
            ["Extra each month", fmt(test.extra), "Even during unpaid months"],
          ]}
        />
        <p>
          The investment drops occur in month six and one year before the end.
          Only earmarked goal savings are included in starting cash. A gap
          invalidates the forecast until it is covered.
        </p>
        <details>
          <summary>Compare end-of-year balances</summary>
          <Grid
            head={["Year", "Baseline", "With setbacks"]}
            rows={test.base.path.map((x, i) => [
              i || "Start",
              test.base.first && i ? "Cash gap" : fmt(x),
              test.hit.first && i ? "Cash gap" : fmt(test.hit.path[i]),
            ])}
          />
        </details>
      </article>
    </>
  );
}
export default function Demo({ children }: { children?: React.ReactNode }) {
  const [at, jump] = useState(4),
    [tab, open] = useState(0),
    [playing, play] = useState(false),
    [v, set] = useState(defaults);
  const [ready, sync] = useState(false);
  useEffect(() => {
    const restore = () => {
      const q = new URLSearchParams(location.search);
      const step = q.get("step");
      open(Math.max(0, screenKeys.indexOf(q.get("scene") || "")));
      jump(step && /^[0-5]$/.test(step) ? Number(step) : 4);
      play(false);
      sync(true);
    };
    const frame = requestAnimationFrame(restore);
    window.addEventListener("popstate", restore);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("popstate", restore);
    };
  }, []);
  useEffect(() => {
    if (!ready || playing) return;
    const url = new URL(location.href);
    if (tab) url.searchParams.set("scene", screenKeys[tab]);
    else url.searchParams.delete("scene");
    if (at !== 4) url.searchParams.set("step", String(at));
    else url.searchParams.delete("step");
    if (url.href !== location.href)
      history.replaceState(history.state, "", url);
  }, [at, tab, ready, playing]);
  const before = at === 5 ? replay(4) : null;
  const h = replay(at),
    model = planFor(h, v);
  const select = (i: number) => {
    play(false);
    jump(i);
  };
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      jump(at + 1);
      if (at + 1 === phases.length - 1) play(false);
    }, 4000);
    return () => clearTimeout(timer);
  }, [playing, at]);
  const p = h.portfolio,
    latest = h.history[at];
  const metric = Number(model.r.gap);
  const delta = decimal(
    cents(latest.net) - cents(h.history[Math.max(at - 1, 0)].net),
  );
  return (
    <main className="demo7" inert={!ready} aria-busy={!ready}>
      <header className="dRow">
        <div className="dBrand">
          <svg aria-hidden="true" width="29" height="29" viewBox="0 0 36 36">
            <path fill="#3359e4" d="M2 27V14L14 2v13L2 27Zm10 6V20L24 8v13L12 33Z"/>
            <path fill="#7e9ffe" d="M22 34V25L34 13v9L22 34Z"/>
          </svg>
          MyFinance <span>Fictional demo</span>
        </div>
        {children}
      </header>
      <div className="dRow dIntro">
        <div>
          <small>January – March 2027 · CAD</small>
          <h1>Jordan’s first 90 days</h1>
          <p>
            Replay a new grad’s pay, bills and savings. No bank connection
            needed.
          </p>
        </div>
        <div className="dControls">
          <button
            onClick={() => {
              set(defaults);
              open(0);
              select(0);
            }}
          >
            Reset
          </button>
          <button
            className="dSolid"
            onClick={() => {
              if (!playing && at >= 4) jump(0);
              play(!playing);
            }}
          >
            {playing ? "Pause replay" : "Play bank updates"}
          </button>
        </div>
      </div>
      {tab === 0 && (
        <Stats
          rows={[
            [
              "Net worth",
              fmt(h.worth),
              h.cleared
                ? "Cash and portfolio"
                : "Provisional · check statement",
            ],
            [
              "Monthly surplus",
              fmt(h.window.net),
              "Average through " + date(h.published),
            ],
            [
              "Monthly goal gap",
              fmt(Math.max(metric, 0)),
              metric > 0 ? "To reach " + fmt(v.target) : "Target within reach",
            ],
          ]}
        />
      )}
      <section className="dTape" aria-label="Bank update timeline">
        {phases.map((s, i) => (
          <button key={s} aria-pressed={at === i} onClick={() => select(i)}>
            <span className={i <= at ? "dDone" : ""} />
            {s}
          </button>
        ))}
      </section>
      <div className="dRow dStory" aria-live="polite">
        <div>
          <strong>{labels[at]}</strong>
          <p>{details[at]}</p>
        </div>
        <button onClick={() => select((at + 1) % phases.length)}>
          {at === 5 ? "Restart" : "Next update"}
        </button>
      </div>
      {before && (
        <details className="receipt" open>
          <summary>Verify the repeated delivery</summary>
          <Grid
            head={["Measure", "First", "Repeat"]}
            rows={[
              ["Ledger entries", before.book.rows.length, h.book.rows.length],
              ["Net worth", fmt(before.worth), fmt(h.worth)],
              ["Monthly surplus", fmt(before.window.net), fmt(h.window.net)],
            ]}
          />
          <p>
            Compare the same batch sent twice. This example runs on fictional
            data in your browser.
          </p>
        </details>
      )}
      <nav aria-label="Fictional data views">
        {scenes.map((s, i) => (
          <button key={s} aria-pressed={tab === i} onClick={() => open(i)}>
            {s}
          </button>
        ))}
      </nav>
      {tab === 0 && (
        <>
          <div className="dTwo">
            <Cash key={h.m} h={h} />
            <article className="dGoals">
              <small>Savings goals</small>
              <h2>{fmt(h.checks[1].expected)} set aside</h2>
              <p>
                The $500 monthly transfer funds the emergency reserve first,
                then the move.
              </p>
              {h.goals.map((g) => (
                <div className="dGoal" key={g.id}>
                  <div className="dRow">
                    <strong>{g.name}</strong>
                    <small>{g.due_month}</small>
                  </div>
                  <progress
                    aria-label={g.name}
                    max={Number(g.target)}
                    value={Number(g.saved)}
                  />
                  <div className="dRow">
                    <span>
                      {fmt(g.saved)} of {fmt(g.target)}
                    </span>
                    <strong>
                      {Math.round((100 * Number(g.saved)) / Number(g.target))}%
                    </strong>
                  </div>
                </div>
              ))}
              <button onClick={() => open(2)}>Adjust my target</button>
            </article>
          </div>
          <div className="dTwo">
            <article>
              <h2>What needs attention</h2>
              <div className="dRule">
                <strong className={h.cleared ? "jade" : "gold"}>
                  {h.cleared
                    ? "All three accounts balance"
                    : "Forecast on hold"}
                </strong>
                <p>
                  {h.cleared
                    ? "Every published closing balance matches the statement."
                    : "Chequing differs by " +
                      fmt(Math.abs(Number(h.checks[0].difference))) +
                      ". The budget still uses February’s closed figures."}
                </p>
              </div>
              <div className="dRule">
                <strong className="gold">
                  {fmt(1000 - h.low.cash)} below the buffer on {date(h.low.day)}
                </strong>
                <p>
                  Rent is due before the first paycheque. A larger opening
                  balance would cover this gap.
                </p>
              </div>
              {at > 0 && (
                <div className="dRule">
                  <strong>Gym membership rose 40%</strong>
                  <p>
                    $20 to $28 in February · $96 more per year if unchanged.
                  </p>
                </div>
              )}
              <button onClick={() => open(1)}>Review bank activity</button>
            </article>
            <article>
              <h2>How the plan changed</h2>
              <p>
                Each update rebuilds the ledger from the original transactions.
                Transfers and pending holds stay out of the surplus.
              </p>
              {h.history.map((item) => (
                <div className="dRow dRule" key={item.label}>
                  <span>{item.label}</span>
                  <strong>{fmt(item.net)}</strong>
                </div>
              ))}
              {at > 0 && <p>Change from previous step · {fmt(delta)}</p>}
              <details>
                <summary>Inspect the last update</summary>
                <p>{latest.summary}</p>
                {latest.notes.map((s, i) => (
                  <small key={i}>{s}</small>
                ))}
              </details>
            </article>
          </div>
        </>
      )}
      {tab === 1 && <Ledger h={h} />}
      {tab === 2 && (
        <Plan h={h} v={v} patch={(x) => set((prev) => ({ ...prev, ...x }))} />
      )}
      {tab === 3 && (
        <>
          <Stats
            rows={[
              ["Portfolio", fmt(p.value), "Started at $25,000"],
              ["New contributions", fmt(p.flow), "End-of-month deposits"],
              [
                "Investment gain",
                fmt(p.gain),
                p.returnPct.toFixed(2) + "% time-weighted",
              ],
            ]}
          />
          <article>
            <h2>What grew and what you added</h2>
            <p>
              Deposits increase the balance without counting as returns. Each
              month’s growth uses the opening value and removes the closing cash
              flow before chaining returns.
            </p>
            <Grid
              head={[
                "Date",
                "Deposit",
                "Gain",
                "Closing balance",
                "Cumulative return",
              ]}
              rows={p.path.map((x) => [
                x.day,
                fmt(x.flow),
                fmt(x.gain),
                fmt(x.value),
                x.returnPct.toFixed(2) + "%",
              ])}
            />
            <p>
              Net worth combines {fmt(h.cash)} in bank cash with {fmt(p.value)}{" "}
              in investments. The fictional household has no loans.
            </p>
          </article>
        </>
      )}
      <footer className="dRow">
        <span>Fictional account · No live orders or transfers</span>
        <button
          onClick={() =>
            download("myfinance-example.json", {
              version: 1,
              step: at,
              history: h.history,
              rows: h.book.rows.map(
                ({
                  id,
                  account,
                  day,
                  memo,
                  amount,
                  pending,
                  category,
                  paired,
                }) => ({
                  id,
                  account,
                  day,
                  memo,
                  amount,
                  pending,
                  category,
                  transfer: !!paired,
                }),
              ),
              checks: h.checks,
              assumptions: v,
              plan: model.r,
              stress: stress(h, v),
              portfolio: p,
            })
          }
        >
          Export scenario
        </button>
      </footer>
    </main>
  );
}
