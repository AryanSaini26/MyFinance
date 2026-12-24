"use client";
import { useState, useRef, useEffect } from "react";
import { Search, PiggyBank } from "lucide-react";
import { SymbolIcon } from "./cockpit";
import { savePlan } from "@/lib/revisions";
import { fmt } from "./instruments";
import type { GoalInput } from "@/lib/goal-plan";
export function Jump({
  tabs,
  go,
  offline,
}: {
  tabs: string[];
  go: (n: number) => void;
  offline: boolean;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [query, edit] = useState(""),
    [at, focus] = useState(0);
  function show() {
    edit("");
    focus(0);
    box.current?.showModal();
    box.current?.querySelector("input")?.focus();
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (document.querySelector("dialog[open]") && !box.current?.open)
          return;
        e.preventDefault();
        if (box.current?.open) box.current.close();
        else show();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const tags = [
    "goals savings wealth income",
    "required budget horizon",
    "bills schedule recurring",
    "salary tax rrsp pay",
    "simulation risk recovery",
    "shares holdings investments",
    "backtest strategy",
    "puts calls collateral assignment",
    "rates bank fx news",
    "saved plans versions",
    "replay practice trading",
    "dashboard",
    "net worth debt",
    "storage data",
    "imports transactions budgets",
    "stocks quotes prices options filings",
    "reconcile statement bank transfers ofx qfx plaid",
    "ask AI coach budget goals savings tax RRSP TFSA FHSA",
    "add goal priority deadline progress saving",
  ];
  const items = tabs
    .map((name, id) => ({ name, id }))
    .filter(
      (x) =>
        !(offline && x.id === 13) &&
        (x.name + " " + tags[x.id])
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  const pick = (i: number) => {
    box.current?.close();
    go(i);
  };
  return (
    <>
      <button className="app-search" aria-label="Find a tool" onClick={show}>
        <Search size={16} />
        <span>Find a tool</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog className="jump" ref={box} aria-label="Find a tool">
        <div className="mx-row">
          <input
            placeholder="Try stock, tax or debt"
            aria-label="Search tools"
            name="tool"
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => {
              edit(e.target.value);
              focus(0);
            }}
            onKeyDown={(e) => {
              if (!items.length) return;
              if (e.key === "Enter") {
                e.preventDefault();
                pick(items[at].id);
              }
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const i =
                  (at + (e.key === "ArrowUp" ? -1 : 1) + items.length) %
                  items.length;
                focus(i);
                box.current
                  ?.querySelectorAll(".results button")
                  [i]?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <button onClick={() => box.current?.close()}>Close</button>
        </div>
        <div className="results">
          {items.map((x, i) => (
            <button
              className={i === at ? "highlight" : ""}
              key={x.id}
              onClick={() => pick(x.id)}
            >
              <SymbolIcon i={x.id} />
              {x.name}
            </button>
          ))}
          {!items.length && <p>No tools found.</p>}
        </div>
      </dialog>
    </>
  );
}
export function Goals({
  onDirty,
  data,
  save,
  start,
}: {
  onDirty: (v: boolean) => void;
  data: GoalInput[];
  save: (g: GoalInput[]) => void;
  start: string;
}) {
  const [list, change] = useState(data),
    [err, set] = useState("");
  const dirty = JSON.stringify(list) !== JSON.stringify(data);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  function field(
    g: GoalInput,
    k: "name" | "target" | "saved" | "due_month",
    title: string,
  ) {
    return (
      <label>
        {title}
        <input
          type={k === "due_month" ? "month" : "text"}
          inputMode={k === "name" || k === "due_month" ? undefined : "decimal"}
          value={g[k]}
          onChange={(e) => {
            set("");
            change(
              list.map((x) =>
                x.id === g.id ? { ...x, [k]: e.target.value } : x,
              ),
            );
          }}
        />
      </label>
    );
  }
  return (
    <section className="surface goalEditor">
      <h2>{!list.length ? "What are you saving for?" : "Your goals"}</h2>
      <p>
        Apply edits to update this draft. Save the plan to keep them. Money
        already saved for a goal should be excluded from your investment
        balance.
      </p>
      {list.map((g) => (
        <details
          key={g.id}
          className="goal-item"
          open={!data.some((x) => x.id === g.id) || undefined}
        >
          <summary>
            <PiggyBank size={21} />
            <span>
              {g.name || "Untitled goal"}
              <small>
                {/^\d{4}-(0[1-9]|1[0-2])$/.test(g.due_month)
                  ? new Date(g.due_month + "-01T00:00:00Z").toLocaleDateString(
                      "en-CA",
                      { timeZone: "UTC", month: "short", year: "numeric" },
                    )
                  : "Choose a due month"}
              </small>
            </span>
            <span>
              {Number(g.target) > 0 &&
              Number(g.saved) >= 0 &&
              g.saved !== "" ? (
                <>
                  {fmt(g.saved)} of {fmt(g.target)}
                  <progress
                    aria-label={g.name + " saved"}
                    max={Number(g.target)}
                    value={Math.min(Number(g.target), Number(g.saved))}
                  />
                </>
              ) : (
                "Review amounts"
              )}
            </span>
            <span>Edit</span>
          </summary>
          <div className="goalLine">
            {field(g, "name", "Goal")}
            {field(g, "target", "Target")}
            {field(g, "saved", "Already saved")}
            {field(g, "due_month", "Due month")}
            <button
              aria-label={"Remove " + g.name}
              onClick={() => change(list.filter((x) => x.id !== g.id))}
            >
              Remove
            </button>
          </div>
        </details>
      ))}
      <div className="mx-row">
        <button
          disabled={list.length >= 100}
          onClick={() =>
            change([
              ...list,
              {
                id: crypto.randomUUID(),
                name: "New goal",
                target: "1000",
                saved: "0",
                due_month: start,
              },
            ])
          }
        >
          + Add goal
        </button>
        <button
          onClick={() => {
            change(data);
            set("");
          }}
        >
          Discard edits
        </button>
        <button
          className="mx-go"
          onClick={() => {
            const parsed = savePlan.shape.goals.safeParse(
              list.map((g) => ({ ...g, name: g.name.trim() })),
            );
            if (
              !parsed.success ||
              parsed.data.some(
                (x) => !x.name || Number(x.target) <= 0 || Number(x.saved) < 0,
              )
            )
              return set(
                "Enter names, positive targets, nonnegative savings and valid due months. Use up to two decimal places.",
              );
            if (
              !list.length &&
              data.length &&
              !confirm("Remove every goal from this draft?")
            )
              return;
            save(parsed.data);
            set("Goals applied to draft.");
          }}
        >
          Apply goals
        </button>
      </div>
      <p role="status">{err}</p>
    </section>
  );
}
