"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  ArrowDownLeft,
  ChevronRight,
  FileCheck2,
  Landmark,
  ChartNoAxesCombined,
  ArrowRight,
} from "lucide-react";
import { useWorkspace, formatMoney } from "./context";
import { cents, decimal } from "@/lib/goal-plan";

function label(value: string, format: "long" | "short" = "short") {
  return new Date(value + "-01T00:00:00Z").toLocaleDateString("en-CA", {
    month: format,
    year: format === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  });
}
function Chart() {
  const {
    currency,
    analytics: { months },
    month,
    setMonth,
  } = useWorkspace();
  const [focus, highlight] = useState("");
  const selected = months.find((m) => m.month === focus) ?? months.at(-1);
  const roof = Math.max(
    1,
    ...months.flatMap((m) => [Number(m.income), Number(m.expenses)]),
  );
  const total = (n: string) => formatMoney(n, currency);
  const today = new Date().toISOString().slice(0, 7);
  return (
    <section className="mf-panel mf-chart">
      <div className="mf-pair">
        <h2>Cash flow</h2>
        {month !== today ? (
          <button onClick={() => setMonth(today)}>This month</button>
        ) : (
          <span>Last six months</span>
        )}
      </div>
      {selected && (
        <>
          <div className="mf-legend">
            <span>{label(selected.month, "long")}</span>
            <span>
              <i />
              Income <strong>{total(selected.income)}</strong>
            </span>
            <span>
              <i />
              Expenses <strong>{total(selected.expenses)}</strong>
            </span>
          </div>
          <div
            className="mf-columns"
            role="group"
            aria-label="Compare monthly income and expenses"
          >
            {months.map((row) => (
              <button
                type="button"
                key={row.month}
                aria-pressed={row.month === selected.month}
                aria-label={
                  label(row.month, "long") +
                  " · Income " +
                  total(row.income) +
                  " · Expenses " +
                  total(row.expenses)
                }
                onClick={() => highlight(row.month)}
                onFocus={() => highlight(row.month)}
                onMouseEnter={() => highlight(row.month)}
              >
                <span className="mf-bars">
                  {[row.income, row.expenses].map((v, i) => (
                    <i
                      key={i}
                      style={{ height: (Number(v) * 100) / roof + "%" }}
                    />
                  ))}
                </span>
                <span>{label(row.month)}</span>
              </button>
            ))}
          </div>
          <p>
            Choose a month to inspect posted totals. Transfers are excluded.
          </p>
        </>
      )}
    </section>
  );
}

export default function Overview() {
  const w = useWorkspace();
  const summary = w.summary.totals.find((t) => t.currency === w.currency);
  const income = summary?.income ?? "0",
    expenses = summary?.expenses ?? "0";
  const net = decimal(cents(income) - cents(expenses));
  const spend = w.summary.spending
    .filter((s) => s.currency === w.currency)
    .sort((a, b) => Number(b.amount) - Number(a.amount));
  const count = w.analytics.allTimeCount;
  const format = (n: string) => formatMoney(n, w.currency);
  const first = !count;
  const filtered = Boolean(
    w.search || w.accountFilter || w.categoryFilter || w.offset,
  );
  const accounts = w.accounts.filter(
    (a) => a.active && a.currency === w.currency,
  );
  const brand = [
    "var(--mf-primary)",
    "#55a9db",
    "#6a64b7",
    "#1b967b",
    "#b68b43",
  ];
  return (
    <div className="mf-overview">
      <section className="mf-scenery">
        <img className="mf-art" src="/original/alpine.webp" alt="" />
        <p>
          {label(w.month, "long")} · {w.currency}
        </p>
        <h2>Net cash flow</h2>
        <strong>{format(net)}</strong>
        <div className="mf-flow">
          <span>
            <ArrowDownLeft size={17} aria-hidden />
            Income <b>{format(income)}</b>
          </span>
          <span>
            <ArrowUpRight size={17} aria-hidden />
            Expenses <b>{format(expenses)}</b>
          </span>
        </div>
      </section>
      {first ? (
        <section className="mf-panel mf-intro">
          <h2>Start with a test account</h2>
          <p>
            Connect a simulated bank or add a transaction to see your{" "}
            {w.currency} cash flow.
          </p>
          <div>
            <Link className="mf-primary" href="/dashboard/profile">
              <Landmark size={17} />
              Connect a bank
            </Link>
            <Link href="/dashboard/transactions">
              Add a transaction <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      ) : null}
      <div className="mf-grid">
        {first ? (
          <section className="mf-panel mf-tools">
            <h2>Explore the workspace</h2>
            <Link href="/dashboard/transactions">
              <FileCheck2 />
              <span>
                <strong>Check a statement</strong>Compare a CSV with posted
                amounts before importing.
              </span>
              <ChevronRight />
            </Link>
            <Link href="/dashboard/goals">
              <ChartNoAxesCombined />
              <span>
                <strong>Plan for a goal</strong>Estimate when your monthly
                surplus can cover a target.
              </span>
              <ChevronRight />
            </Link>
          </section>
        ) : (
          <Chart />
        )}
        <section className="mf-panel mf-breakdown">
          <div className="mf-pair">
            <h2>Spending</h2>
            <Link href="/dashboard/budget">
              Edit limits <ChevronRight size={15} />
            </Link>
          </div>
          {spend.length ? (
            <>
              <div className="mf-money">{format(expenses)}</div>
              <div className="mf-strip" aria-hidden>
                {spend.map((s, i) => (
                  <i
                    key={s.category_id}
                    style={{
                      flexGrow: Number(s.amount),
                      background: brand[i] ?? "var(--mf-muted)",
                    }}
                  />
                ))}
              </div>
              {spend.slice(0, 5).map((s, i) => (
                <Link
                  className="mf-category"
                  key={s.category_id}
                  href="/dashboard/transactions"
                  onClick={() => {
                    w.setSearch("");
                    w.setAccountFilter("");
                    w.setCategoryFilter(s.category_id);
                  }}
                >
                  <i style={{ background: brand[i] }} />
                  <span>{w.categoryName(s.category_id)}</span>
                  <b>{format(s.amount)}</b>
                  <ChevronRight size={15} />
                </Link>
              ))}
              {spend.length > 5 && <p>+ {spend.length - 5} more categories</p>}
            </>
          ) : (
            <div className="mf-no-spend">
              <ChartNoAxesCombined size={28} aria-hidden />
              <p>No posted spending this month.</p>
              <Link href="/dashboard/budget">
                Set a monthly limit <ArrowRight size={15} />
              </Link>
            </div>
          )}
        </section>
      </div>
      <div className="mf-grid">
        <section className="mf-panel">
          <div className="mf-pair">
            <h2>
              {filtered ? "Filtered transactions" : "Recent transactions"}
            </h2>
            <Link href="/dashboard/transactions">
              View list <ChevronRight size={15} />
            </Link>
          </div>
          {w.entries.length ? (
            w.entries.slice(0, 5).map((t) => (
              <div className="mf-row" key={t.id}>
                <span>
                  {t.description}
                  <small>
                    {t.date} ·{" "}
                    {t.pending ? "Pending" : w.categoryName(t.category_id)}
                  </small>
                </span>
                <strong className={Number(t.amount) > 0 ? "mf-in" : ""}>
                  {format(t.amount)}
                </strong>
              </div>
            ))
          ) : (
            <p>
              {filtered
                ? "No transactions match your filters."
                : "No entries this month."}
            </p>
          )}
        </section>
        <section className="mf-panel">
          <div className="mf-pair">
            <h2>Accounts</h2>
            <Link href="/dashboard/profile">
              Manage <ChevronRight size={15} />
            </Link>
          </div>
          {accounts.map((a) => (
            <div key={a.id} className="mf-row">
              <span>{a.name}</span>
              <strong>
                {a.current_balance === null
                  ? "Manual"
                  : format(a.current_balance)}
              </strong>
            </div>
          ))}
          {!accounts.length && <p>No active {w.currency} accounts.</p>}
          <div className="mf-row">
            <span>Posted this month</span>
            <strong>{summary?.count ?? 0}</strong>
          </div>
          <div className="mf-row">
            <span>Overall Transactions</span>
            <strong>{count}</strong>
          </div>
        </section>
      </div>
    </div>
  );
}
