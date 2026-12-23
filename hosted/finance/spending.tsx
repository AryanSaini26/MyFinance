"use client";
import { BudgetEditor } from "./budget-editor";
import { api } from "@/lib/client-api";
import { useMemo, useState } from "react";
import { statement, sampleStatement, template } from "@/lib/statement";
import {
  Metrics,
  Grid,
  fmt,
  Plot,
  attempt,
  download,
  FileInput,
} from "./instruments";
import { cents, decimal } from "@/lib/goal-plan";
type Report = ReturnType<typeof statement>;
export default function Spending({
  initialText,
  currency,
  apply,
  clear,
}: {
  initialText?: string;
  currency: string;
  apply: (r: Report) => void;
  clear: () => void;
}) {
  const [text, change] = useState(initialText ?? sampleStatement),
    [rules, edit] = useState(initialText ? "" : "Market,Groceries"),
    [limits, set] = useState(
      initialText
        ? ""
        : "Housing,1800\nGroceries,550\nDining,75\nSubscriptions,20",
    ),
    [roll, toggle] = useState(true),
    [mode, weekly] = useState(false),
    [page, move] = useState(0);
  const [version, remember] = useState(0),
    [msg, say] = useState(""),
    [busy, lock] = useState(false);
  async function sync(mode: string) {
    lock(true);
    try {
      if (mode === "read") {
        const b = await api<{
          text: string;
          rules: string;
          limits: string;
          roll: boolean;
          version: number;
        }>("sheet");
        remember(b.version);
        if (!b.version) return say("No saved worksheet yet.");
        change(b.text);
        edit(b.rules);
        set(b.limits);
        toggle(b.roll);
        move(0);
        say(
          "Loaded saved worksheet v" +
            b.version +
            ". Apply again to update Plan.",
        );
      } else if (mode === "save") {
        const b = await api<{ version: number }>("sheet", "POST", {
          text,
          rules,
          limits,
          roll,
          version,
        });
        remember(b.version);
        say("Saved worksheet v" + b.version);
      } else if (
        confirm(
          "Delete the saved statement? Your open draft will stay on screen.",
        )
      ) {
        await api("sheet", "DELETE");
        remember(0);
        say("Removed the saved worksheet.");
      }
    } catch {
      say(
        "Check sign-in or load the latest version first. Export your current work before replacing it.",
      );
    } finally {
      lock(false);
    }
  }
  const result = useMemo(
    () => attempt(() => statement(text, rules, limits)),
    [text, rules, limits],
  );
  const r = result.ok ? result.data : null,
    periods = r ? (mode ? r.weeks : r.months).slice(-12) : [],
    latest = r?.months.at(-1);
  const net = (a: string, b: string) => fmt(decimal(cents(a) - cents(b)));
  const index = r ? Math.min(page, Math.floor((r.rows.length - 1) / 25)) : 0;
  return (
    <>
      <div className="mx-title">
        <div>
          <small>LOCAL STATEMENT · {currency}</small>
          <h2>Spending</h2>
        </div>
        <button
          onClick={() =>
            download("spending.json", { currency, text, rules, limits, roll })
          }
        >
          Export workspace
        </button>
      </div>
      <p>
        Starts with fictional transactions. Load one currency at a time. This
        worksheet stays in this tab unless you save the statement. Only monthly
        totals you apply can become part of a saved plan.
      </p>
      <div className="cloud">
        <button disabled={busy || !r} onClick={() => sync("save")}>
          Save statement
        </button>
        <button disabled={busy} onClick={() => sync("read")}>
          Load saved statement
        </button>
        <button disabled={busy} onClick={() => sync("delete")}>
          Delete saved statement
        </button>
        <p role="status">{msg}</p>
      </div>
      <details>
        <summary>Import or edit transactions</summary>
        <p>
          Use the exact header below. Enter debits as negative amounts. Mark
          both sides of an internal move as Transfer. The last column accepts
          posted or pending. Quote descriptions containing commas.
        </p>
        <code>{template}</code>
        <FileInput
          set={(t) => {
            change(t);
            move(0);
          }}
        />
        <textarea
          aria-label="Statement CSV"
          rows={8}
          value={text}
          onChange={(e) => {
            change(e.target.value);
            move(0);
          }}
        />
        <p>
          Split one debit across categories by entering Food:60|Home:40 for a
          $100 purchase. A stated category takes priority. For a blank category
          the first matching description rule wins.
        </p>
        <div className="mx-fields">
          <label>
            Merchant fragment,category
            <textarea
              rows={4}
              value={rules}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <label>
            Category,monthly limit
            <textarea
              rows={4}
              value={limits}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        </div>
        <div className="mx-row">
          <button
            onClick={() => {
              change(sampleStatement);
              move(0);
            }}
          >
            Load fictional rows
          </button>
          <button
            onClick={() => {
              change(template + "\n");
              move(0);
              clear();
            }}
          >
            Clear rows and unlink totals
          </button>
          <label>
            Restore worksheet
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  if (file.size > 2000000) throw Error();
                  const j = JSON.parse(await file.text());
                  if (
                    j.currency !== currency ||
                    typeof j.roll !== "boolean" ||
                    [j.text, j.rules, j.limits].some(
                      (x) => typeof x !== "string",
                    )
                  )
                    throw Error();
                  statement(j.text, j.rules, j.limits);
                  change(j.text);
                  edit(j.rules);
                  set(j.limits);
                  toggle(j.roll);
                  move(0);
                  alert(
                    "Worksheet restored. Apply totals again to update the plan.",
                  );
                } catch {
                  alert("Choose a valid worksheet in " + currency + ".");
                }
              }}
            />
          </label>
        </div>
      </details>
      {!result.ok && <p role="alert">{result.message}</p>}
      {r && latest && (
        <BudgetEditor
          key={limits}
          budgets={r.budgets}
          set={set}
          month={latest.month}
          roll={roll}
        />
      )}
      {r && latest && (
        <>
          <Metrics
            rows={[
              ["Latest month", latest.month],
              ["Income", fmt(latest.income)],
              ["Spending", fmt(latest.expenses)],
              ["Left over", net(latest.income, latest.expenses)],
            ]}
          />
          <div className="mx-panel">
            <div className="mx-title">
              <h3>Cash flow</h3>
              <div className="mx-row">
                <button aria-pressed={!mode} onClick={() => weekly(false)}>
                  Monthly
                </button>
                <button aria-pressed={mode} onClick={() => weekly(true)}>
                  Weekly
                </button>
              </div>
            </div>
            {periods.length > 1 && (
              <Plot
                labels={periods.map((x) => x.month)}
                series={[
                  {
                    name: "Income",
                    values: periods.map((x) => Number(x.income)),
                  },
                  {
                    name: "Spending",
                    values: periods.map((x) => Number(x.expenses)),
                  },
                ]}
              />
            )}
            <Grid
              head={[mode ? "Week of" : "Month", "Income", "Spent", "Net"]}
              rows={periods.map((x) => [
                x.month,
                fmt(x.income),
                fmt(x.expenses),
                net(x.income, x.expenses),
              ])}
            />
            <p>
              {r.skipped} duplicates skipped · {r.excluded} pending or transfer
              entries excluded. Only periods with activity are shown. Check for
              partial months before using these totals.
            </p>
            <button className="mx-go" onClick={() => apply(r)}>
              Use {r.observations.length} months in Plan
            </button>
            <p>
              Copies monthly averages into the draft and makes these rows
              available for recurring bill review. Reapply after edits. The
              source ledger stays unchanged.
            </p>
          </div>
          <div className="mx-panel">
            <div className="mx-title">
              <h3>Budget · {latest.month}</h3>
              <label>
                <input
                  type="checkbox"
                  checked={roll}
                  onChange={(e) => toggle(e.target.checked)}
                />{" "}
                Roll over unused limits
              </label>
            </div>
            <p>
              Unused limits carry across consecutive months in this statement. A
              missing month resets the carry. Overages stay in their original
              month.
            </p>
            {r.budgets.map((x) => {
              const total =
                x.limit === null
                  ? null
                  : cents(x.limit) + (roll ? cents(x.carry) : 0n);
              const left = total === null ? null : total - cents(x.spent);
              return (
                <div className="mx-goal" key={x.category}>
                  <div className="mx-title">
                    <b>{x.category}</b>
                    <span>{fmt(x.spent)} spent</span>
                  </div>
                  {total !== null && left !== null ? (
                    <>
                      <progress
                        style={{
                          width: "100%",
                          accentColor: left < 0n ? "#ffbf7e" : "#73e2bd",
                        }}
                        max={Math.max(0.01, Number(total) / 100)}
                        value={Number(x.spent)}
                        aria-label={x.category + " spending"}
                      />
                      <small
                        style={{ color: left < 0n ? "#ffbf7e" : undefined }}
                      >
                        {fmt(decimal(left < 0n ? -left : left))}{" "}
                        {left < 0n ? "over" : "remaining"} · {fmt(x.limit!)}{" "}
                        limit{roll && " + " + fmt(x.carry) + " carried"}
                      </small>
                    </>
                  ) : (
                    <small>No limit set</small>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mx-panel">
            <h3>Statement review</h3>
            <Grid
              head={[
                "Date",
                "Merchant",
                "Account",
                "Amount",
                "Category",
                "Source",
              ]}
              rows={r.rows
                .slice(index * 25, index * 25 + 25)
                .map((x) => [
                  x.date,
                  x.description,
                  x.account_id,
                  fmt(x.amount),
                  x.category_id,
                  x.pending ? "Pending" : x.reason,
                ])}
            />
            <div className="mx-row">
              <button disabled={!index} onClick={() => move(index - 1)}>
                Previous page
              </button>
              <small>
                {index + 1} of {Math.ceil(r.rows.length / 25)}
              </small>
              <button
                disabled={(index + 1) * 25 >= r.rows.length}
                onClick={() => move(index + 1)}
              >
                Next page
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
