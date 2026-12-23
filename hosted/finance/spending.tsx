"use client";
import { ArrowDownToLine } from "lucide-react";
import { BudgetMap } from "./budget-map";
import { BudgetEditor } from "./budget-editor";
import { api, RequestError } from "@/lib/client-api";
import { useEffect, useMemo, useRef, useState } from "react";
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
type Draft = { text: string; rules: string; limits: string; roll: boolean };
type Remote = Draft & { version: number };
type Report = ReturnType<typeof statement>;
export default function Spending({
  onSheet,
  initialText,
  currency,
  apply,
  clear,
}: {
  onSheet: (sheet: Report | null, example: boolean) => void;
  initialText?: string;
  currency: string;
  apply: (r: Report) => void;
  clear: () => void;
}) {
  const editor = useRef<HTMLDetailsElement>(null);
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
  const [review, compare] = useState<Remote>();
  const [saved, mark] = useState<string>();
  const [hasCopy, exists] = useState(false);
  const [conflict, warn] = useState(false);
  const pending = useRef<{ payload: string; request: string } | null>(null);
  const draft = { text, rules, limits, roll };
  const payload = JSON.stringify(draft);
  function accept(remote: Remote) {
    const { text, rules, limits, roll } = remote;
    change(text);
    edit(rules);
    set(limits);
    toggle(roll);
    remember(remote.version);
    mark(JSON.stringify({ text, rules, limits, roll }));
    exists(true);
    pending.current = null;
    compare(undefined);
    warn(false);
    move(0);
    say("Loaded v" + remote.version + ". Apply totals again to update Plan.");
  }
  async function sync(mode: "read" | "save" | "delete") {
    lock(true);
    say("");
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 15000);
    try {
      if (mode === "read") {
        const b = await api<Remote & { deleted?: boolean }>(
          "sheet",
          "GET",
          undefined,
          timeout.signal,
        );
        if (!b.version || b.deleted) {
          remember(b.version);
          mark(undefined);
          exists(false);
          compare(undefined);
          pending.current = null;
          warn(false);
          return say("No saved worksheet. Your local draft is unchanged.");
        }
        if (
          JSON.stringify({
            text: b.text,
            rules: b.rules,
            limits: b.limits,
            roll: b.roll,
          }) === payload
        ) {
          // Only advance the baseline. Edits made during the read stay local.
          mark(payload);
          remember(b.version);
          exists(true);
          compare(undefined);
          pending.current = null;
          warn(false);
          return say("Verified saved copy v" + b.version + ".");
        }
        compare(b);
        warn(true);
        say("Review both copies before replacing your draft.");
      } else if (mode === "save") {
        if (pending.current?.payload !== payload)
          pending.current = { payload, request: crypto.randomUUID() };
        const b = await api<{ version: number }>(
          "sheet",
          "POST",
          { ...draft, version, request: pending.current.request },
          timeout.signal,
        );
        mark(payload);
        remember(b.version);
        exists(true);
        pending.current = null;
        warn(false);
        say("Saved worksheet v" + b.version + ".");
      } else if (
        hasCopy &&
        confirm(
          "Delete saved worksheet v" +
            version +
            "? Your local draft will stay on screen.",
        )
      ) {
        const b = await api<{ version: number }>(
          "sheet?version=" + version,
          "DELETE",
          undefined,
          timeout.signal,
        );
        remember(b.version);
        pending.current = null;
        mark(undefined);
        exists(false);
        compare(undefined);
        warn(false);
        say("Saved worksheet removed. Local draft retained.");
      }
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        warn(true);
        say(
          "The saved copy changed. Compare versions before saving again. Your draft is intact.",
        );
      } else if (error instanceof RequestError && error.status === 401) {
        say("Sign in to use private storage. You can still export this draft.");
      } else if (
        error instanceof RequestError &&
        [400, 413].includes(error.status)
      ) {
        say(error.message);
      } else {
        say(
          "Could not confirm the request. Check the saved copy or retry. Your draft is intact.",
        );
      }
    } finally {
      clearTimeout(timer);
      lock(false);
    }
  }
  const reviewed = useMemo(
    () =>
      review
        ? attempt(() => statement(review.text, review.rules, review.limits))
        : null,
    [review],
  );
  const result = useMemo(
    () => attempt(() => statement(text, rules, limits)),
    [text, rules, limits],
  );
  const r = result.ok ? result.data : null,
    periods = r ? (mode ? r.weeks : r.months).slice(-12) : [],
    latest = r?.months.at(-1);
  useEffect(() => {
    onSheet(r, text === sampleStatement);
  }, [r, text, onSheet]);
  const net = (a: string, b: string) => fmt(decimal(cents(a) - cents(b)));
  const index = r ? Math.min(page, Math.floor((r.rows.length - 1) / 25)) : 0;
  return (
    <>
      <div className="hub-heading">
        <div>
          <h1>Spending</h1>
          <p>
            {text === sampleStatement ? "Fictional transactions" : "Worksheet"}{" "}
            · {currency} · Edits stay in this tab until saved or applied.
          </p>
        </div>
        <div className="hub-actions">
          <button
            onClick={() =>
              download("spending.json", { currency, text, rules, limits, roll })
            }
          >
            <ArrowDownToLine size={15} /> Export workspace
          </button>
          <button
            className="mx-go"
            onClick={() => {
              if (editor.current) {
                editor.current.open = true;
                editor.current
                  .querySelector("summary")
                  ?.focus({ preventScroll: true });
                editor.current.scrollIntoView({ block: "start" });
              }
            }}
          >
            Import or edit
          </button>
        </div>
      </div>
      {r && latest && (
        <BudgetMap report={r} currency={currency} roll={roll} toggle={toggle} />
      )}
      {r && latest && (
        <BudgetEditor
          key={JSON.stringify([text, rules, limits])}
          months={r.months}
          budgets={r.budgets}
          set={set}
          month={latest.month}
          roll={roll}
        />
      )}
      <details className="mx-panel sheet-sync">
        <summary>
          Save or load a worksheet ·{" "}
          {conflict
            ? "Review needed"
            : saved === payload
              ? "Saved v" + version
              : hasCopy
                ? "Unsaved changes"
                : "Local draft"}
        </summary>
        <p>
          Save a private copy of the rows, rules, limits and rollover setting.
          Changes to Plan are separate.
        </p>
        <div className="cloud">
          <button
            disabled={busy || !r || conflict || saved === payload}
            onClick={() => sync("save")}
          >
            Save statement
          </button>
          <button disabled={busy} onClick={() => sync("read")}>
            {conflict ? "Compare saved copy" : "Load saved statement"}
          </button>
          <button
            disabled={busy || !hasCopy || conflict}
            onClick={() => sync("delete")}
          >
            Delete saved statement
          </button>
        </div>
        <p role="status">{busy ? "Checking private storage…" : msg}</p>
        {review && (
          <div className="sheet-review">
            <h3>Review saved worksheet v{review.version}</h3>
            <p>
              Different settings or data ·{" "}
              {(["text", "rules", "limits", "roll"] as const)
                .filter((k) => review[k] !== draft[k])
                .map(
                  (k) =>
                    ({
                      text: "transactions",
                      rules: "merchant rules",
                      limits: "limits",
                      roll: "rollover",
                    })[k],
                )
                .join(", ") || "none"}
            </p>
            {reviewed?.ok && (
              <Grid
                head={["Worksheet", "Rows", "Last month", "Expenses"]}
                rows={[
                  [
                    "This tab",
                    String(r?.rows.length ?? "—"),
                    latest?.month ?? "—",
                    latest ? fmt(latest.expenses) : "—",
                  ],
                  [
                    "Saved v" + review.version,
                    String(reviewed.data.rows.length),
                    reviewed.data.months.at(-1)?.month ?? "—",
                    fmt(reviewed.data.months.at(-1)?.expenses ?? "0"),
                  ],
                ]}
              />
            )}
            <p>
              Keep this draft to continue editing. Your next save will replace
              the reviewed version. Loading the saved copy discards local
              changes, including unapplied budget edits. Exports include applied
              limits only.
            </p>
            <div className="cloud">
              <button
                disabled={busy}
                onClick={() => {
                  const { text, rules, limits, roll } = review;
                  mark(JSON.stringify({ text, rules, limits, roll }));
                  remember(review.version);
                  pending.current = null;
                  exists(true);
                  warn(false);
                  compare(undefined);
                  say(
                    "Draft retained. Save statement will replace v" +
                      review.version +
                      " only if it is still current.",
                  );
                }}
              >
                Keep this draft
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  download("spending-draft.json", { currency, ...draft })
                }
              >
                Export draft
              </button>
              <button
                disabled={busy || !reviewed?.ok}
                onClick={() => accept(review)}
              >
                Replace draft with v{review.version}
              </button>
            </div>
          </div>
        )}
      </details>
      <details ref={editor} className="statement-import">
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
