"use client";
import { useState, useMemo, useRef, useEffect } from "react";
import { cents, decimal } from "@/lib/goal-plan";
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
import { deriveBudget, type FollowPlan } from "@/lib/ledger-plan";
import {
  defaultWindow,
  todayCanada,
  type BudgetWindow,
  type LiveBudget,
} from "@/lib/live-budget";
export type Flow = {
  book: Book;
  base: FollowPlan["base"];
  budget: LiveBudget | null;
  error: string;
  demo: boolean;
};
const accountList = (items: Entry[]) =>
  JSON.stringify([...new Set(items.map((e) => e.account))].sort());
type Action = {
  follow?: FollowPlan;
  auto?: boolean;
  id?: string;
  value?: string;
  items?: Entry[];
  check?: Period;
};
type Picker = Window & {
  showOpenFilePicker?: () => Promise<FileSystemFileHandle[]>;
};
const empty = { account: "", from: "", to: "", opening: "", closing: "" };
function inspect(b: Book, p: Period) {
  return balance(b.rows, p.account, p.opening, p.closing, p.from, p.to);
}
export default function BankSync({
  send,
  base,
  onFlow,
  openPlan,
}: {
  base?: FollowPlan["base"];
  onFlow: (v: Flow | null) => void;
  openPlan: () => void;
  send: (text: string) => void;
}) {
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
  const [demoFollow, demoLink] = useState<FollowPlan>();
  const [opts, configure] = useState<BudgetWindow>(defaultWindow);
  const [date, tick] = useState(() => todayCanada());
  const [approved, approve] = useState<string>();
  const [watch, monitor] = useState(false);
  const [stamp, mark] = useState("");
  const retry = useRef({ next: 0, count: 0 });
  const follow = sample ? demoFollow : saved?.follow;
  const policy = follow ?? opts;
  const result = useMemo(
    () =>
      book ? deriveBudget(book, policy, sample ? "2027-01-01" : date) : null,
    [book, policy, sample, date],
  );
  const budget = result?.budget;
  const anchor = follow?.base.plan ?? base?.plan;
  const difference =
    anchor && budget
      ? decimal(
          cents(budget.net) - cents(anchor.takeHome) + cents(anchor.expenses),
        )
      : undefined;
  useEffect(() => {
    onFlow(
      follow && result && book
        ? { book, base: follow.base, ...result, demo: !!sample }
        : null,
    );
  }, [follow, result, sample, onFlow, book]);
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
    approve(undefined);
    monitor(false);
    mark("");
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
    const frame = requestAnimationFrame(() => {
      allow(!!(window as Picker).showOpenFilePicker);
      void load();
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  function example() {
    reset();
    demoLink(undefined);
    configure(defaultWindow);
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
        if (op === "follow" || op === "pause") {
          demoLink(body.follow);
          say("Example only · private plan unchanged.");
        } else if (op === "sync") {
          const r = reconcile(sample, demoFeed());
          show(r.book);
          say(r.summary);
        } else if (op === "check" && body.check) {
          show(checkPeriod(sample, body.check));
          say("Example statement checked.");
        } else if (
          op === "pair" ||
          op === "unpair" ||
          op === "category" ||
          op === "exclude" ||
          op === "include"
        ) {
          show(adjust(sample, body.id!, op, body.value ?? ""));
          say("Example updated.");
        }
        return;
      }
      if (!saved) return;
      const v = await api<BankView>("bank", "POST", {
        op,
        version: saved.version,
        scope: saved.scope,
        ...body,
      });
      set(v);
      if (op === "import" && draft) change(draft);
      if (op === "import" && body.items) {
        stage(undefined);
        if (file) approve(accountList(body.items));
      }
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
      monitor(false);
      approve(undefined);
      mark("");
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
  useEffect(() => {
    if (!saved || busy || batch || sample) return;
    const snapshot = saved;
    let cancelled = false,
      running = false;
    const shouldStop = () =>
      cancelled || document.visibilityState !== "visible";
    async function check() {
      if (shouldStop() || running) return;
      tick(todayCanada());
      if (Date.now() < retry.current.next) return;
      const bank = snapshot.connected && snapshot.auto;
      const watching = !!(watch && file && approved);
      if (!bank && !watching && !snapshot.follow) return;
      running = true;
      try {
        const fresh = await api<BankView>("bank");
        if (shouldStop()) return;
        if (fresh.scope !== snapshot.scope)
          throw Error("Account changed. Reload this page.");
        if (fresh.version !== snapshot.version) {
          set(fresh);
          if (watching) {
            monitor(false);
            say("Ledger changed elsewhere. Review before resuming file sync.");
          }
          return;
        }
        let body: (Action & { op: string }) | undefined;
        if (
          bank &&
          (fresh.pages ||
            !fresh.updated ||
            Date.now() - Date.parse(fresh.updated) >= 900000)
        )
          body = { op: "sync", auto: true };
        if (watching && file) {
          const f = await file.getFile();
          if (f.size > 1500000) throw Error("File is over 1.5 MB.");
          const entries = parseBankFile(await f.text(), nickname);
          if (accountList(entries) !== approved)
            throw Error("The accounts in this file changed.");
          const delta = reconcile(fresh.book, { items: entries, removed: [] });
          if (delta.changed) body = { op: "import", items: entries };
        }
        if (shouldStop()) return;
        if (body) {
          const next = await api<BankView>("bank", "POST", {
            ...body,
            scope: fresh.scope,
            version: fresh.version,
          });
          if (cancelled) return;
          set(next);
          say(next.message ?? "Ledger updated.");
        }
        retry.current = { count: 0, next: 0 };
        mark(new Date().toLocaleTimeString());
      } catch {
        if (cancelled) return;
        if (watching) {
          monitor(false);
          approve(undefined);
          say(
            "File checks stopped. Recheck the file, accounts and access before resuming.",
          );
        } else {
          const count = Math.min(5, retry.current.count + 1);
          retry.current = { count, next: Date.now() + 30000 * 2 ** count };
          say(
            "Automatic check failed. Will retry in " +
              2 ** (count - 1) +
              " min. You can also reload the ledger.",
          );
        }
      } finally {
        running = false;
      }
    }
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    if (
      snapshot.auto &&
      (!snapshot.updated ||
        snapshot.pages ||
        Date.now() - Date.parse(snapshot.updated) >= 900000)
    )
      void check();
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [saved, busy, batch, sample, watch, file, approved, nickname]);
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
      {!sample && !saved && !busy && (
        <section className="surface first-version">
          <h3>See how a bank update changes your budget</h3>
          <p>
            Try the example, then sync once. A pending café purchase settles,
            rent changes and a duplicate fee disappears. The example stays on
            this device.
          </p>
          <a href="/demo">Explore a fictional household →</a>
        </section>
      )}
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
                        approve(undefined);
                        monitor(false);
                        mark("");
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
                      approve(undefined);
                      monitor(false);
                      mark("");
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
                        approve(undefined);
                        monitor(false);
                        mark("");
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
                  {file && approved && !batch && (
                    <button
                      disabled={busy}
                      aria-pressed={watch}
                      onClick={() => {
                        retry.current = { next: 0, count: 0 };
                        monitor(!watch);
                      }}
                    >
                      {watch ? "Stop watching file" : "Watch linked file"}
                    </button>
                  )}
                  <small>
                    {watch
                      ? "Watching every 30 seconds while visible. Changes to reviewed accounts save automatically."
                      : "Read-only · link lasts until refresh. Review and save once to enable automatic imports."}
                  </small>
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
                        disabled={busy || (!preview.data.changed && !file)}
                        className="mx-go"
                        onClick={() => act("import", { items: batch })}
                      >
                        {preview.data.changed
                          ? "Save & reconcile"
                          : "Approve unchanged file"}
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
                    aria-pressed={!!saved.auto}
                    onClick={() => {
                      retry.current = { count: 0, next: 0 };
                      void act("auto", { auto: !saved.auto });
                    }}
                  >
                    {saved.auto
                      ? "Pause bank checks"
                      : "Check every 15 minutes"}
                  </button>
                  <small>
                    Checks run while this app is visible. Your bank determines
                    when new entries arrive.
                  </small>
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
                    requested. Authorize on Plaid, then sync manually or enable
                    timed checks.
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
      {!sample && stamp && <small>Last automatic check · {stamp}</small>}
      {(rows.length > 0 || follow) && (
        <div className="mx-panel bank-flow">
          <div className="mx-row">
            <div>
              <small>
                {follow
                  ? budget
                    ? "Following posted activity"
                    : "Plan on hold"
                  : "Monthly averages · CAD"}
                {sample ? " · Example · January 2027" : ""}
              </small>
              <h3>Plan from transactions</h3>
            </div>
            {!follow && (
              <div className="mx-choice">
                <label>
                  Look back{" "}
                  <select
                    aria-label="Look back"
                    value={opts.months}
                    onChange={(e) =>
                      configure({
                        ...opts,
                        months: Number(
                          e.target.value,
                        ) as BudgetWindow["months"],
                      })
                    }
                  >
                    {[1, 3, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} month{n > 1 ? "s" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={opts.partial}
                    onChange={(e) =>
                      configure({ ...opts, partial: e.target.checked })
                    }
                  />{" "}
                  Include this month
                </label>
              </div>
            )}
          </div>
          {budget ? (
            <>
              <Metrics
                rows={[
                  ["Monthly inflow", fmt(budget.takeHome)],
                  ["Monthly spending", fmt(budget.expenses)],
                  ["Available for goals", fmt(budget.net)],
                ]}
              />
              <p>
                {budget.start} – {budget.stop} · {budget.observations.length}{" "}
                active month(s).{" "}
                {budget.partial ? "Includes a partial month. " : ""}Excludes
                pending entries and matched transfers. All included credits
                count as income. In the ledger, use Skip in plan for refunds,
                loans or exceptional items. Statement balances stay unchanged.
              </p>
              {anchor && difference && (
                <p>
                  <strong>{fmt(difference)} per month</strong> compared with the{" "}
                  {follow ? "original linked" : "current"} budget. Income
                  changed by{" "}
                  {fmt(
                    decimal(cents(budget.takeHome) - cents(anchor.takeHome)),
                  )}{" "}
                  and spending by{" "}
                  {fmt(
                    decimal(cents(budget.expenses) - cents(anchor.expenses)),
                  )}
                  .
                </p>
              )}
              <details>
                <summary>Review monthly totals and sources</summary>
                {budget.observations.map((m) => (
                  <details key={m.month}>
                    <summary>
                      {m.month} · {m.count} posted · {fmt(m.income)} in ·{" "}
                      {fmt(m.expenses)} out
                    </summary>
                    <Grid
                      head={[
                        "Date",
                        "Account",
                        "Description",
                        "CAD",
                        "Treatment",
                      ]}
                      rows={rows
                        .filter((r) => r.day.slice(0, 7) === m.month)
                        .map((r) => [
                          r.day,
                          r.account,
                          r.memo,
                          fmt(r.amount),
                          r.pending
                            ? "Pending"
                            : r.paired
                              ? "Transfer"
                              : r.excluded
                                ? "Skipped"
                                : r.day > (sample ? "2027-01-01" : date)
                                  ? "Future"
                                  : Number(r.amount) > 0
                                    ? "Inflow"
                                    : "Spending",
                        ])}
                    />
                  </details>
                ))}
              </details>
            </>
          ) : (
            <p role="status">{result?.error}</p>
          )}
          <p>
            Link your current scenario to recalculate income, spending and the
            forecast whenever posted totals change. Saved versions stay intact.
            Manual edits pause the link for this session.
          </p>
          <div className="mx-choice">
            {follow ? (
              <>
                <button className="mx-go" onClick={openPlan}>
                  View plan
                </button>
                <button disabled={busy} onClick={() => act("pause")}>
                  Unlink plan
                </button>
              </>
            ) : (
              <button
                className="mx-go"
                disabled={busy || !base || !budget || !!batch}
                onClick={() =>
                  base && act("follow", { follow: { ...opts, base } })
                }
              >
                Link plan
              </button>
            )}
            {!follow && !base && (
              <small>Complete a valid CAD plan first.</small>
            )}
          </div>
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
                    <button key={p.account + p.to} onClick={() => change(p)}>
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
                stay in balances and drop out of income and spending. For
                unrelated entries, set a manual category on one row to dismiss
                the suggestion.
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
              head={[
                "Date",
                "Description",
                "Account",
                "CAD",
                "Category",
                "Forecast",
              ]}
              rows={selected.slice(start, start + 10).map((r) => [
                r.day,
                <>
                  {r.memo}
                  {r.pending && <small> · Pending</small>}
                </>,
                r.account,
                <span
                  key={r.uid}
                  className={Number(r.amount) > 0 ? "matched" : ""}
                >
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
                r.paired ? (
                  "Transfer"
                ) : r.pending ? (
                  "Pending"
                ) : (
                  <button
                    disabled={busy}
                    onClick={() =>
                      act(r.excluded ? "include" : "exclude", { id: r.uid })
                    }
                  >
                    {r.excluded ? "Include in plan" : "Skip in plan"}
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
