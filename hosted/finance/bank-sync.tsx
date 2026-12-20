"use client";
import { useState, useMemo, useRef, useEffect } from "react";
import { api } from "@/lib/client-api";
import {
  blank,
  balance,
  reconcile,
  asSheet,
  parseBankFile,
  adjust,
  categoryFor,
  suggestions,
  checkPeriod,
  statementFields,
  type Entry,
  type Book,
  type Period,
} from "@/lib/bank";
import { SymbolIcon } from "./cockpit";
import type { BankView } from "@/lib/bank-service";
import { statement, template } from "@/lib/statement";
import { fmt, attempt, Grid, Metrics, download } from "./instruments";
const initial =
  template +
  "\n" +
  [
    "a,2026-12-01,Everyday,Payroll,3800,Income,posted",
    "b,2026-12-02,Everyday,Rent,-1200,Housing,posted",
    "c,2026-12-03,Everyday,Move to savings,-300,,posted",
    "d,2026-12-04,Savings,From chequing,300,,posted",
    "e,2026-12-05,Everyday,Café,-55,Dining,pending",
    "f,2026-12-06,Everyday,Duplicate fee,-10,Fees,posted",
  ].join("\n");
const demoFeed = () => ({
  items: parseBankFile(
    template +
      ",pending_id\nb,2026-12-02,Everyday,Rent,-1250,Housing,posted,\ng,2026-12-07,Everyday,Café,-60,Dining,posted,e",
    "",
  ),
  removed: ["f"],
});
type Action = { id?: string; value?: string; items?: Entry[]; check?: Period };
type Picker = Window & {
  showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
};
const empty = { account: "", from: "", to: "", opening: "", closing: "" };
function inspect(b: Book, p: Period) {
  return balance(b.rows, p.account, p.opening, p.closing, p.from, p.to);
}
export default function BankSync({ send }: { send: (text: string) => void }) {
  const [saved, set] = useState<BankView>(),
    [sample, show] = useState<Book>(),
    [busy, lock] = useState(true),
    [msg, say] = useState(""),
    [nickname, name] = useState(""),
    [batch, stage] = useState<Entry[]>(),
    [period, change] = useState(empty),
    [file, hold] = useState<FileSystemFileHandle>(),
    [canPick, allow] = useState(false);
  const [search, find] = useState(""),
    [offset, move] = useState(0),
    [filter, limit] = useState("All");
  const current = useRef(0);
  const [draft, propose] = useState<Period | null>(null);
  const [drag, over] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [filename, describe] = useState("");

  const book = sample ?? saved?.book,
    rows = book?.rows ?? [];
  const pairs = useMemo(() => (book ? suggestions(book) : []), [book]);
  const accounts = Array.from(new Set(rows.map((x) => x.account))).sort();
  const preview = useMemo(
    () =>
      batch && book
        ? attempt(() => reconcile(book, { items: batch, removed: [] }))
        : null,
    [batch, book],
  );
  const checked = book && attempt(() => inspect(book, period));
  const ok =
    checked?.ok &&
    checked.data.count > 0 &&
    Number(checked.data.difference) === 0;
  const selected = rows.filter(
    (r) =>
      (filter === "All" ||
        (filter === "Pending"
          ? r.pending
          : filter === "Transfers"
            ? !!r.paired
            : !categoryFor(r))) &&
      [r.memo, r.account, categoryFor(r), r.day, r.amount]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  const start = Math.max(
    0,
    Math.min(offset, Math.floor((selected.length - 1) / 10) * 10),
  );
  function reset() {
    stage(undefined);
    hold(undefined);
    change(empty);
    find("");
    move(0);
    limit("All");
    say("");
  }
  async function load() {
    const seq = ++current.current;
    lock(true);
    try {
      const v = await api<BankView>("bank");
      if (seq === current.current) {
        set(v);
        say("");
      }
    } catch {
      say(
        "Could not read the private ledger. Reload to try again. The example runs locally.",
      );
    } finally {
      if (seq === current.current) lock(false);
    }
  }
  useEffect(() => {
    allow(!!(window as Picker).showOpenFilePicker);
    void load();
  }, []);
  function example() {
    reset();
    if (sample) {
      show(undefined);
      return;
    }
    show(
      reconcile(blank(), { items: parseBankFile(initial, ""), removed: [] })
        .book,
    );
    change({
      account: "Everyday",
      opening: "1000",
      closing: "3190",
      from: "2026-12-01",
      to: "2026-12-31",
    });
    say(
      "Try Sync example to settle the café charge, correct rent and remove a duplicate fee.",
    );
  }
  async function act(op: string, body: Action = {}) {
    if (busy) return;
    say("");
    lock(true);
    try {
      if (sample) {
        if (op === "sync") {
          const r = reconcile(sample, demoFeed());
          show(r.book);
          say(r.summary);
        } else if (op === "check" && body.check) {
          show(checkPeriod(sample, body.check));
          say("Example statement checked.");
        } else if (op === "pair" || op === "unpair" || op === "category") {
          show(adjust(sample, body.id!, op, body.value ?? ""));
          say("Example updated.");
        }
        return;
      }
      if (!saved) return;
      const v = await api<BankView>("bank", "POST", {
        op,
        version: saved.version,
        ...body,
      });
      set(v);
      if (op === "import" && draft) change(draft);
      stage(undefined);
      if (op === "clear") reset();
      say(v.message ?? "");
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Could not update ledger. Reload and retry.",
      );
    } finally {
      lock(false);
    }
  }
  async function read(f?: File, choose = false) {
    stage(undefined);
    say("");
    lock(true);
    try {
      let h = file;
      if (choose) {
        [h] = await (window as Picker).showOpenFilePicker!();
        hold(h);
      }
      if (!f && h) f = await h.getFile();
      if (!f || f.size > 1500000) throw Error("Choose one file below 1.5 MB.");
      const text = await f.text(),
        entries = parseBankFile(text, nickname);
      stage(entries);
      describe(f.name);
      const draft = statementFields(text, entries);
      if (draft && book) {
        const prior = book.checks?.find(
          (p) =>
            p.account === draft.account &&
            Date.parse(draft.from) - Date.parse(p.to) === 86400000 &&
            inspect(book, p).difference === "0.00" &&
            inspect(book, p).count > 0,
        );
        if (prior) draft.opening = prior.closing;
      }
      propose(draft);
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError")
        say(
          e.name === "ZodError"
            ? "Check each amount, date and transaction ID."
            : e.message,
        );
    } finally {
      lock(false);
    }
  }
  function pass() {
    try {
      const text = asSheet(book!);
      statement(text, "", "");
      send(text);
    } catch (e) {
      say(e instanceof Error ? e.message : "Check data before continuing.");
    }
  }
  return (
    <section className="bank">
      <div className="mx-row">
        <div>
          <small>
            CAD ·{" "}
            {sample ? "Local example" : saved ? "Private ledger" : "Workspace"}
          </small>
          <h2>Bank sync</h2>
        </div>
        <div className="mx-choice">
          {!sample && (
            <button disabled={busy} onClick={() => void load()}>
              Reload ledger
            </button>
          )}
          <button disabled={busy} onClick={example}>
            {sample ? "Exit example" : "Try example"}
          </button>
          {sample && (
            <button
              className="mx-go"
              disabled={busy}
              onClick={() => act("sync")}
            >
              Sync example
            </button>
          )}
        </div>
      </div>
      <div role="status" aria-live="polite">
        {busy ? "Working…" : msg}
      </div>
      {!sample && saved && (
        <div className="mx-panel sources">
          <small>
            {saved.updated
              ? "Last update · " + new Date(saved.updated).toLocaleString()
              : "Choose a source"}
          </small>
          {!saved.connected && !saved.linking && (
            <>
              <h3>Import a statement</h3>
              <p>
                Choose a CAD file with transaction IDs. Keep the same nickname
                on repeat imports. You’ll review changes before saving rows to
                your private ledger.
              </p>
              <div className="upload-area">
                <div>
                  <label>
                    Account nickname
                    <input
                      placeholder="Required for OFX / QFX"
                      value={nickname}
                      maxLength={100}
                      disabled={busy}
                      onChange={(e) => {
                        name(e.target.value);
                        stage(undefined);
                        hold(undefined);
                      }}
                    />
                  </label>
                  <p>
                    For a multi-account CSV, leave this blank to use each row’s
                    account.
                  </p>
                  <a
                    className="csv-demo"
                    download="MyFinance-template.csv"
                    href={
                      "data:text/csv;charset=utf-8," +
                      encodeURIComponent(template + ",pending_id\n")
                    }
                  >
                    Download CSV template ↓
                  </a>
                </div>
                <div>
                  <button
                    className={"dropfile " + (drag ? "highlight" : "")}
                    disabled={busy}
                    onClick={() => picker.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      over(true);
                    }}
                    onDragLeave={() => over(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      over(false);
                      if (busy) return;
                      if (e.dataTransfer.files.length !== 1) {
                        say("Select one file at a time.");
                        return;
                      }
                      hold(undefined);
                      void read(e.dataTransfer.files[0]);
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="27"
                      height="27"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    >
                      <path d="M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5" />
                    </svg>
                    <strong>
                      {batch ? filename : "Drop a statement here or browse"}
                    </strong>
                    <small>CSV, OFX or QFX · Up to 1.5 MB</small>
                  </button>
                  <input
                    hidden
                    ref={picker}
                    aria-label="Statement file"
                    type="file"
                    disabled={busy}
                    accept=".csv,.ofx,.qfx"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        hold(undefined);
                        void read(f);
                      }
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>
              {canPick && (
                <div className="mx-choice">
                  <button disabled={busy} onClick={() => read(undefined, true)}>
                    Link local file
                  </button>
                  {file && (
                    <button disabled={busy} onClick={() => read()}>
                      Recheck linked file
                    </button>
                  )}
                  <small>Read-only · link lasts until refresh</small>
                </div>
              )}
              <details>
                <summary>Format and import rules</summary>
                <p>
                  Up to 5,000 rows. Use one account per OFX/QFX or include an
                  account nickname in each CSV row. A nickname above overrides
                  CSV account names. Remove sensitive details from descriptions.
                  Use YYYY-MM-DD, negative debits and positive credits, or
                  separate debit and credit columns. Optional pending_id links a
                  posted entry to its pending ID. Missing rows stay in your
                  ledger.
                </p>
                <code>{template},pending_id</code>
              </details>
              {preview &&
                (preview.ok ? (
                  <div className="bank-review">
                    <h3>Review changes</h3>
                    {draft && (
                      <p>
                        {draft.account} · {draft.from || "No posted dates"} –{" "}
                        {draft.to || "No posted dates"}{" "}
                        {draft.opening &&
                          " · Previous close " + fmt(draft.opening)}{" "}
                        {draft.closing && " · Bank close " + fmt(draft.closing)}
                        . Verify dates and balances after saving.
                      </p>
                    )}
                    <p>
                      {preview.data.summary} · {preview.data.stats.unchanged}{" "}
                      unchanged
                    </p>
                    <div className="bank-notes">
                      {preview.data.notes.map((n, i) => (
                        <div key={i}>{n}</div>
                      ))}
                    </div>
                    <div className="mx-choice">
                      <button
                        disabled={busy || !preview.data.changed}
                        className="mx-go"
                        onClick={() => act("import", { items: batch })}
                      >
                        Save &amp; reconcile
                      </button>
                      <button disabled={busy} onClick={() => stage(undefined)}>
                        Discard preview
                      </button>
                    </div>
                  </div>
                ) : (
                  <p role="alert">{preview.message}</p>
                ))}
            </>
          )}
          {!saved.configured ? (
            <p>
              Direct bank sync needs a configured Plaid account. File imports
              are ready.
            </p>
          ) : (
            <>
              <h3>Plaid · {saved.configured}</h3>
              {saved.connected ? (
                <div className="mx-choice">
                  <button
                    disabled={busy}
                    className="mx-go"
                    onClick={() => act("sync")}
                  >
                    {saved.pages
                      ? "Continue sync · " + saved.pages + " pages staged"
                      : "Sync bank"}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      confirm(
                        "Revoke bank access? Your saved ledger will remain.",
                      ) && act("unlink")
                    }
                  >
                    Disconnect bank
                  </button>
                </div>
              ) : saved.linking ? (
                <div className="mx-choice">
                  {saved.url ? (
                    <a target="_blank" rel="noreferrer" href={saved.url}>
                      Open Plaid securely
                    </a>
                  ) : (
                    <span>
                      Return here once you finish the Plaid window, or cancel
                      and restart.
                    </span>
                  )}
                  <button disabled={busy} onClick={() => act("finish")}>
                    Finish connection
                  </button>
                  <button disabled={busy} onClick={() => act("cancel")}>
                    Cancel setup
                  </button>
                </div>
              ) : rows.length ? (
                <p>
                  Direct sync requires an empty ledger. Keep files and Plaid
                  separate to avoid duplicates.
                </p>
              ) : (
                <>
                  <p>
                    One Canadian institution · CAD accounts only · 90 days
                    requested. Authorize on Plaid, then refresh on demand.
                  </p>
                  <button disabled={busy} onClick={() => act("start")}>
                    Begin Plaid link
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {!sample &&
        saved &&
        !rows.length &&
        !batch &&
        !saved.connected &&
        !saved.linking && (
          <div className="bank-steps">
            {[
              [
                16,
                "Review changes",
                "See additions, corrections and repeated entries before you save.",
              ],
              [
                14,
                "Reconcile balances",
                "Check posted transactions against the bank’s closing balance.",
              ],
              [
                0,
                "Update your plan",
                "Confirm transfers and review monthly totals in Spending.",
              ],
            ].map(([i, title, caption]) => (
              <div key={title}>
                <SymbolIcon i={Number(i)} />
                <h3>{title}</h3>
                <p>{caption}</p>
              </div>
            ))}
          </div>
        )}
      {!!book && !!rows.length && (
        <>
          <Metrics
            rows={[
              ["Accounts", accounts.length],
              ["Posted", rows.filter((r) => !r.pending).length],
              ["Pending", rows.filter((r) => r.pending).length],
              ["Transfers matched", rows.filter((r) => r.paired).length / 2],
            ]}
          />
          <div className="mx-panel">
            <div className="mx-row">
              <h3>Reconcile a statement</h3>
              <strong className={ok ? "matched" : "variance"}>
                {ok
                  ? "Balanced"
                  : checked?.ok
                    ? "Difference " + fmt(checked.data.difference)
                    : "Enter your balances"}
              </strong>
            </div>
            <div className="mx-fields">
              <label>
                Account
                <select
                  value={period.account}
                  onChange={(e) =>
                    change({
                      ...period,
                      account: e.target.value,
                      opening: "",
                      closing: "",
                    })
                  }
                >
                  <option value="">Choose account</option>
                  {accounts.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              {(["from", "to", "opening", "closing"] as const).map((k, i) => (
                <label key={k}>
                  {["From", "Through", "Opening ($)", "Closing ($)"][i]}
                  <input
                    type={i < 2 ? "date" : "text"}
                    value={period[k]}
                    onChange={(e) => change({ ...period, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            {checked?.ok && period.account && (
              <>
                <div className="balance-proof">
                  {[
                    ["Opening", fmt(period.opening)],
                    ["Deposits", "+" + fmt(checked.data.credits)],
                    ["Withdrawals", "−" + fmt(checked.data.debits)],
                    ["Expected close", fmt(checked.data.expected)],
                  ].map(([k, x]) => (
                    <div key={k}>
                      <small>{k}</small>
                      <strong>{x}</strong>
                    </div>
                  ))}
                </div>
                {!ok && (
                  <p className="variance">
                    {!checked.data.count
                      ? "No posted activity in this period."
                      : "The statement is " +
                        fmt(Math.abs(Number(checked.data.difference))) +
                        (Number(checked.data.difference) > 0
                          ? " above"
                          : " below") +
                        " the ledger. Review the dates, fees and missing transactions."}{" "}
                    {checked.data.pending &&
                    checked.data.pendingTotal === checked.data.difference
                      ? "Including pending entries explains the difference. Check that you entered the posted balance."
                      : ""}
                  </p>
                )}
              </>
            )}
            <div className="mx-row">
              <span>
                {checked?.ok
                  ? "Expected " +
                    fmt(checked.data.expected) +
                    " · " +
                    checked.data.count +
                    " posted · " +
                    checked.data.pending +
                    " pending excluded"
                  : "Enter the opening and closing balances for the selected dates."}
              </span>
              <button
                disabled={busy || !ok}
                onClick={() => act("check", { check: period })}
              >
                Save statement check
              </button>
            </div>
            {!!book.checks?.length && (
              <Grid
                head={["Account", "Through", "Closing", "Review"]}
                rows={book.checks.map((p) => {
                  const check = inspect(book, p);
                  return [
                    p.account,
                    p.to,
                    fmt(p.closing),
                    <button onClick={() => change(p)}>
                      {!check.count
                        ? "Missing entries"
                        : Number(check.difference)
                          ? "Recheck " + fmt(check.difference)
                          : "Balanced"}
                    </button>,
                  ];
                })}
              />
            )}
          </div>
          {!!pairs.length && (
            <div className="mx-panel">
              <h3>Possible transfers</h3>
              <p>
                Confirm the same money moved between your accounts. Both entries
                stay in balances and drop out of income and spending.
              </p>
              {pairs.map(([x, y]) => {
                const [a, b] = Number(x.amount) < 0 ? [x, y] : [y, x];
                return (
                  <div className="mx-row bank-match" key={a.uid + b.uid}>
                    <div>
                      <strong>
                        {a.account} → {b.account} · {fmt(b.amount)}
                      </strong>
                      <br />
                      <small>
                        {a.day} · {a.memo} / {b.day} · {b.memo}
                      </small>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => act("pair", { id: a.uid, value: b.uid })}
                    >
                      Match transfer
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <div className="mx-panel">
            <div className="mx-row">
              <h3>Transactions</h3>
              <button className="mx-go" onClick={pass}>
                Review in Spending
              </button>
            </div>
            <div className="mx-fields">
              <label>
                Search
                <input
                  value={search}
                  placeholder="Merchant, date, account or amount"
                  onChange={(e) => {
                    find(e.target.value);
                    move(0);
                  }}
                />
              </label>
              <label>
                Show
                <select
                  value={filter}
                  onChange={(e) => {
                    limit(e.target.value);
                    move(0);
                  }}
                >
                  {["All", "Pending", "Transfers", "Uncategorized"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            <Grid
              head={["Date", "Description", "Account", "CAD", "Category"]}
              rows={selected.slice(start, start + 10).map((r) => [
                r.day,
                <>
                  {r.memo}
                  {r.pending && <small> · Pending</small>}
                </>,
                r.account,
                <span className={Number(r.amount) > 0 ? "matched" : ""}>
                  {fmt(r.amount)}
                </span>,
                r.paired ? (
                  <button
                    disabled={busy}
                    onClick={() => act("unpair", { id: r.uid })}
                  >
                    Unlink transfer
                  </button>
                ) : (
                  <button
                    disabled={busy}
                    onClick={() => {
                      const value = prompt(
                        "Category for " +
                          r.memo +
                          ". Leave blank to restore original.",
                        categoryFor(r),
                      );
                      if (value !== null)
                        void act("category", { id: r.uid, value });
                    }}
                  >
                    {categoryFor(r) || "Categorize"}
                  </button>
                ),
              ])}
            />
            <div className="mx-row">
              <small>
                {selected.length ? start + 1 : 0}–
                {Math.min(start + 10, selected.length)} of {selected.length}
              </small>
              <div className="mx-choice">
                <button disabled={start === 0} onClick={() => move(start - 10)}>
                  Previous
                </button>
                <button
                  disabled={selected.length <= start + 10}
                  onClick={() => move(start + 10)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      {book && !!book.audit.length && (
        <details className="mx-panel">
          <summary>Recent changes · {book.audit.length}</summary>
          {book.audit.map((a, i) => (
            <p key={i}>
              {new Date(a.at).toLocaleString()} · {a.label}
            </p>
          ))}
        </details>
      )}
      {!sample && saved && !!saved.book.audit.length && (
        <div className="mx-choice">
          <button onClick={() => download("MyFinance-bank.json", saved.book)}>
            Export ledger
          </button>
          {!saved.connected && !saved.linking && (
            <button
              disabled={busy}
              onClick={() =>
                confirm(
                  "Delete all imported bank entries and statement checks? Separate Spending and Plan copies remain.",
                ) && act("clear")
              }
            >
              Clear bank ledger
            </button>
          )}
        </div>
      )}
    </section>
  );
}
