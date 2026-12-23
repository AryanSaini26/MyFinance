"use client";
import { useMemo, useState } from "react";
import { caps } from "@/lib/budget-caps";
import { cents, decimal } from "@/lib/goal-plan";
import { balances, budgetFor, type Sheet } from "@/lib/statement";
import { attempt, fmt } from "./instruments";
export function BudgetEditor({
  budgets,
  months,
  set,
  month,
  roll,
}: {
  months: Sheet["months"];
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
  const preview = useMemo(
    () => attempt(() => balances(budgetFor(months, caps(rows)), roll)),
    [months, rows, roll],
  );
  const draft = preview.ok ? preview.data : null;
  const after = new Map(draft?.items.map((x) => [x.category, x]));
  const before = balances(budgets, roll);
  const gaps = before.items.filter((x) => {
    const left = after.get(x.category)?.left;
    return (
      left !== null && left !== undefined && left < 0n && left < (x.left ?? 0n)
    );
  });
  const [from, F] = useState(""),
    [to, T] = useState(""),
    [sum, S] = useState("");
  return (
    <details className="mx-panel">
      <summary>Edit category budgets · {month}</summary>
      <p>
        Monthly limits apply to every month in this worksheet. Clear an amount
        to remove its limit. Review the recalculated carry before you apply.
      </p>
      <div role="status" className="bm-draft">
        {!preview.ok ? (
          <p>{preview.message}</p>
        ) : (
          draft && (
            <>
              <b>Draft limits · {fmt(decimal(draft.limits))}</b>
              <p>
                Overages before offsets change from {fmt(decimal(before.over))}{" "}
                to {fmt(decimal(draft.over))}. {fmt(decimal(draft.unassigned))}{" "}
                in purchases without a limit.
              </p>
              {gaps.length > 0 && (
                <p className="bm-amber">
                  Larger shortfall in {gaps.map((x) => x.category).join(", ")}.
                </p>
              )}
            </>
          )
        )}
      </div>
      {rows.map((row, i) => {
        const b = budgets[i],
          balance = after.get(row.category.trim())?.left ?? null;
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
                {!draft
                  ? "Check draft"
                  : balance === null
                    ? "No limit"
                    : balance < 0n
                      ? fmt(decimal(-balance)) + " over"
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
        className="mx-go"
        disabled={!draft}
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
      <button
        onClick={() => {
          edit(
            budgets.map((b) => ({
              category: b.category,
              value: b.limit ?? "",
            })),
          );
          F("");
          T("");
          S("");
          say("Restored current limits.");
        }}
      >
        Reset draft
      </button>
      <span role="status">{err}</span>
      <p>
        Export the workspace to keep these limits. Apply its totals to update
        the planner.
      </p>
    </details>
  );
}
