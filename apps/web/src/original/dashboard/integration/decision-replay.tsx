"use client";
import { useRef, useState } from "react";
import { api } from "@/lib/client-api";

type Report = {
  ID: string;
  Month: string;
  Currency: string;
  Category: string;
  From: number;
  Limit: number;
  Spent: number;
};
type Fact = {
  Date: string;
  Category: string;
  Currency: string;
  Cents: number;
  Pending: boolean;
  Removed: boolean;
  Pair: string;
};
type Result = Report & {
  To: number;
  Revised: number;
  FirstFlip: number;
  Groups: {
    Delta: number;
    Necessary: boolean;
    Changes: {
      Revision: number;
      Row: string;
      Before: Fact | null;
      After: Fact | null;
      Reason: string;
      Delta: number;
    }[];
  }[];
};
const call = <T,>(body: unknown) => api<T>("ledger/replay", "POST", body);
const money = (n: number) =>
  (n < 0 ? "−" : "") +
  "$" +
  Math.floor(Math.abs(n) / 100).toLocaleString("en-CA") +
  "." +
  String(Math.abs(n) % 100).padStart(2, "0");
const fact = (v: Fact | null) =>
  v
    ? [
        v.Date,
        v.Category,
        v.Currency,
        money(v.Cents),
        v.Removed
          ? "removed"
          : v.Pending
            ? "pending"
            : v.Pair
              ? "paired"
              : "posted",
      ].join(" ")
    : "absent";

export default function DecisionReplay({ currency }: { currency: string }) {
  const [month, setMonth] = useState(() =>
    new Date().toISOString().slice(0, 7),
  );
  const [limit, setLimit] = useState("1000.00"),
    [category, setCategory] = useState("");
  const [reports, setReports] = useState<Report[]>([]),
    [selected, select] = useState("");
  const [to, setTo] = useState(""),
    [busy, wait] = useState(false),
    [error, say] = useState("");
  const [data, show] = useState<Result>(),
    [excluded, toggle] = useState<number[]>([]),
    [page, start] = useState(0);
  const retry = useRef({ body: "", id: "" });
  async function load(action: "save" | "list" | "compare") {
    wait(true);
    say("");
    show(undefined);
    toggle([]);
    start(0);
    try {
      if (action === "list") {
        const list = await call<Report[]>({ action });
        setReports(list);
        select(list[0]?.ID ?? "");
        setTo("");
        if (!list.length) say("No saved reports yet.");
        return;
      }
      let id = selected;
      if (action === "save") {
        if (!/^\d{1,12}(\.\d{1,2})?$/.test(limit) || !Number(limit) || !month)
          throw Error(
            "Choose a month and enter a positive limit with up to two decimals.",
          );
        const [whole, decimal = ""] = limit.split(".");
        const input = {
          action,
          month,
          currency,
          category: category || undefined,
          limit: Number(whole) * 100 + Number(decimal.padEnd(2, "0")),
        };
        const body = JSON.stringify(input);
        if (retry.current.body !== body)
          retry.current = { body, id: crypto.randomUUID() };
        const saved = await call<Report>({ ...input, id: retry.current.id });
        id = saved.ID;
        select(id);
        setReports([saved, ...reports.filter((x) => x.ID !== id)].slice(0, 30));
        setTo("");
        retry.current = { body: "", id: "" };
      }
      show(
        await call<Result>({
          action: "compare",
          id,
          to: action === "compare" && to ? Number(to) : undefined,
        }),
      );
    } catch (e) {
      say(e instanceof Error ? e.message : "Unable to load replay");
    } finally {
      wait(false);
    }
  }
  const total = data
    ? excluded.reduce((sum, i) => sum - data.Groups[i].Delta, data.Revised)
    : 0;
  return (
    <details className="mx-panel">
      <summary style={{ cursor: "pointer", fontWeight: 650 }}>
        Decision Replay
      </summary>
      <p>
        Save a monthly spending decision, then check how later edits changed it.
        Only posted purchases count. Credits, transfers and pending charges are
        excluded. The limit stays fixed.
      </p>
      <fieldset disabled={busy} style={{ minWidth: 0 }}>
        <div className="mx-row">
          <label>
            Report month
            <input
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </label>
          <label>
            Limit ({currency})
            <input
              inputMode="decimal"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
          <label>
            Report category
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All purchases</option>
              {[
                "dining",
                "groceries",
                "shopping",
                "transport",
                "utilities",
                "entertainment",
                "health",
                "travel",
                "other",
              ].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <button type="button" className="mx-go" onClick={() => load("save")}>
            Save report
          </button>
          <button type="button" onClick={() => load("list")}>
            Load recent reports
          </button>
        </div>
        {reports.length > 0 && (
          <div className="mx-row">
            <label style={{ maxWidth: "100%" }}>
              Saved report
              <select
                style={{ maxWidth: "100%" }}
                value={selected}
                onChange={(e) => {
                  select(e.target.value);
                  setTo("");
                  show(undefined);
                }}
              >
                {reports.map((x) => (
                  <option value={x.ID} key={x.ID}>
                    {x.Month} · {x.Currency} {money(x.Limit)} ·{" "}
                    {x.Category || "All"} · r{x.From} · {x.ID.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              End revision
              <input
                type="number"
                min={0}
                placeholder="Latest"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <button type="button" onClick={() => load("compare")}>
              Compare revisions
            </button>
          </div>
        )}
      </fieldset>
      <p role="status">{busy ? "Loading report…" : error}</p>
      {data && (
        <>
          <h3>
            {data.Month} · {data.Currency} · {data.Category || "All purchases"}
          </h3>
          <p>
            Saved {money(data.Spent)} at r{data.From} → revised{" "}
            {money(data.Revised)} at r{data.To}. Limit {money(data.Limit)}.{" "}
            {data.FirstFlip
              ? "First verdict change at r" + data.FirstFlip + "."
              : "No verdict change."}
          </p>
          <strong aria-live="polite">
            With selected changes · {money(total)} ·{" "}
            {total > data.Limit ? "Over limit" : "Within limit"}
          </strong>
          <p>
            {data.Groups.length
              ? "Exclude a group to test the outcome. Decisive means removing that group alone restores the original verdict."
              : "No relevant changes since the saved report."}
          </p>
          {data.Groups.slice(page, page + 8).map((g, j) => {
            const i = page + j;
            return (
              <div key={i} style={{ marginBlock: 12 }}>
                <button
                  type="button"
                  aria-pressed={!excluded.includes(i)}
                  onClick={() =>
                    toggle(
                      excluded.includes(i)
                        ? excluded.filter((k) => k !== i)
                        : [...excluded, i],
                    )
                  }
                >
                  {excluded.includes(i) ? "Restore" : "Exclude"} group {i + 1} ·{" "}
                  {money(g.Delta)} {g.Necessary ? "· Decisive" : ""}
                </button>
                <details>
                  <summary>
                    {g.Changes[0].Reason} · {g.Changes.length} record changes
                  </summary>
                  {g.Changes.map((c) => (
                    <p key={c.Revision + c.Row}>
                      r{c.Revision} · {c.Row.slice(0, 8)} · {c.Reason} ·{" "}
                      {money(c.Delta)}
                      <br />
                      {fact(c.Before)} → {fact(c.After)}
                    </p>
                  ))}
                </details>
              </div>
            );
          })}
          <div className="mx-row">
            {page > 0 && (
              <button onClick={() => start(page - 8)}>Previous groups</button>
            )}
            {page + 8 < data.Groups.length && (
              <button onClick={() => start(page + 8)}>Next groups</button>
            )}
            {excluded.length > 0 && (
              <button onClick={() => toggle([])}>Reset changes</button>
            )}
          </div>
        </>
      )}
    </details>
  );
}
