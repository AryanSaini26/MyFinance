"use client";
import { useState } from "react";
import { caps } from "@/lib/review";
import { cents, decimal } from "@/lib/goal-plan";
import { fmt } from "./instruments";
export function BudgetEditor({
  budgets,
  set,
  month,
  roll,
}: {
  budgets: {
    category: string;
    limit: string | null;
    spent: string;
    carry: string;
  }[];
  set: (s: string) => void;
  month: string;
  roll: boolean;
}) {
  const [rows, edit] = useState(() =>
      budgets.map((b) => ({ category: b.category, value: b.limit ?? "" })),
    ),
    [err, say] = useState("");
  const posted = budgets.reduce((n, r) => n + cents(r.spent), 0n);
  const uncovered = budgets.filter((r) => r.limit === null);
  const total = budgets.reduce((n, r) => n + cents(r.limit ?? "0"), 0n);
  const [from, F] = useState(""),
    [to, T] = useState(""),
    [sum, S] = useState("");
  return (
    <details className="mx-panel">
      <summary>
        Edit category budgets · {month} · {fmt(decimal(posted))} spent ·{" "}
        {fmt(decimal(total))} budgeted
      </summary>
      <p>
        Set monthly limits for this worksheet. A blank amount removes a limit.{" "}
        {uncovered.length} categories have no limit. Positive carry is{" "}
        {roll ? "on" : "off"}. Remaining amounts update after applying.
      </p>
      {rows.map((row, i) => {
        const b = budgets[i],
          balance =
            b?.limit != null
              ? cents(b.limit) + (roll ? cents(b.carry) : 0n) - cents(b.spent)
              : null;
        return (
          <div className="br-line" key={i}>
            <label>
              Category
              <input
                readOnly={!!b}
                value={row.category}
                onChange={(e) =>
                  edit(
                    rows.map((a, k) =>
                      k === i ? { ...a, category: e.target.value } : a,
                    ),
                  )
                }
              />
            </label>
            <label>
              Monthly limit
              <input
                aria-label={(row.category || "New") + " limit"}
                inputMode="decimal"
                value={row.value}
                onChange={(e) =>
                  edit(
                    rows.map((a, k) =>
                      k === i ? { ...a, value: e.target.value } : a,
                    ),
                  )
                }
              />
            </label>
            <span>
              {fmt(b?.spent ?? 0)} spent
              <br />
              <b className={balance !== null && balance < 0n ? "br-low" : ""}>
                {balance === null
                  ? "Unbudgeted"
                  : fmt(decimal(balance)) + " left"}
              </b>
            </span>
          </div>
        );
      })}
      <button onClick={() => edit([...rows, { category: "", value: "" }])}>
        + Category
      </button>
      <details>
        <summary>Move part of a monthly limit</summary>
        <p>
          This changes limits across the worksheet, including any carry
          recalculation.
        </p>
        <div className="mx-fields">
          {(
            [
              ["From", from, F],
              ["To", to, T],
            ] as const
          ).map(([label, v, change]) => (
            <label key={label}>
              {label}
              <select value={v} onChange={(e) => change(e.target.value)}>
                <option value="">Select category</option>
                {rows.map((x, k) => (
                  <option key={k} value={k}>
                    {x.category}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Amount
            <input
              inputMode="decimal"
              value={sum}
              onChange={(e) => S(e.target.value)}
            />
          </label>
        </div>
        <button
          onClick={() => {
            try {
              if (
                !from ||
                !to ||
                from === to ||
                cents(sum) <= 0n ||
                cents(rows[+from].value) < cents(sum)
              )
                throw Error();
              const draft = rows.map((r, i) =>
                i === +from || i === +to
                  ? {
                      ...r,
                      value: decimal(
                        cents(r.value || "0") +
                          (i === +to ? 1n : -1n) * cents(sum),
                      ),
                    }
                  : r,
              );
              caps(draft);
              edit(draft);
              S("");
              say("Moved in draft. Apply limits to confirm.");
            } catch {
              say(
                "Choose two categories and a positive amount within the source limit.",
              );
            }
          }}
        >
          Move in draft
        </button>
      </details>
      <button
        onClick={() => {
          try {
            set(caps(rows));
            say("Applied to this worksheet.");
          } catch (e) {
            say((e as Error).message);
          }
        }}
      >
        Apply limits
      </button>{" "}
      <span role="status">{err}</span>
      <p>
        Save the worksheet to keep these limits. Apply its totals to update the
        planner.
      </p>
    </details>
  );
}
