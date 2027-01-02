import { parseStatement } from "./ofx.mjs";
import { showWindow } from "./posting-review.mjs";
import { parseBank, cap, accountScope } from "./bank-file.mjs";
import { reconcile, readBalance, comparePostings } from "./reconciliation.mjs";

const base = "Date,Amount,Balance,Category\n2027-05-02,200,1200,Income\n";
const purchase = "2027-05-07,-25,1125,Groceries";
const funded = base + "2027-05-05,-50,1150,Transfer\n";
const twins = funded + "2027-05-07,-12.50,1137.50,Groceries\n2027-05-07,-12.50,1125,Groceries";
const revised = funded + "2027-05-07,-11,1139,Groceries\n2027-05-07,-14,1125,Groceries";
const lagLedger = base + "2027-05-05,-25,1175,Food\n2027-05-06,-25,1150,Food\n2027-05-09,-25,1125,Food";
const crowdedLedger = lagLedger.replace("05-05","05-04").replace("05-06","05-08");
const ofxExample = "<OFX><STMTRS><CURDEF>CAD<BANKACCTFROM><BANKID>demo<ACCTID>sample</BANKACCTFROM><BANKTRANLIST>" +
  [["02", "200.00"], ["05", "-40.00"], ["07", "-35.00"]].map(([day,amount]) =>
    `<STMTTRN><TRNTYPE>OTHER<DTPOSTED>202705${day}<TRNAMT>${amount}<FITID>sample-${day}</STMTTRN>`).join("") +
  "</BANKTRANLIST></STMTRS></OFX>";
const cases = {
  ofx: ofxExample,
  overlap: base + "2027-05-04,-25,1175,Food\n2027-05-05,-25,1150,Food\n2027-05-09,-25,1125,Food",
  shifted: base + "2027-05-04,-25,1175,Food\n2027-05-05,-25,1150,Food\n2027-05-07,-25,1125,Food",
  missing: base + purchase,
  complete: funded + purchase,
  split: funded + "2027-05-07,-5,1145,Groceries\n2027-05-07,-20,1125,Groceries",
  offset: base + "2027-05-05,-40,1150,Transfer\n2027-05-07,-35,1125,Groceries"
};

function styles() {
  if (document.getElementById("rcStyles")) return;
  const css = document.createElement("link");
  css.id = "rcStyles";
  css.rel = "stylesheet";
  css.href = "/myfinance/reconcile.css?v=63";
  document.head.append(css);
}

const paths = {
  add: "M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5",
  save: "M12 3v13m-5-5 5 5 5-5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5",
  undo: "M3 10h12a6 6 0 0 1 0 12h-4M9 4l-6 6 6 6",
  compare: "M3 7h17l-4-4m5 14H4l4 4",
  check: "m4 12 5 5L20 6",
};
const icon = name => `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="${paths[name]}"/></svg>`;

const dateFormat = new Intl.DateTimeFormat("en-CA", { month: "short", day: "numeric", year:"numeric", timeZone:"UTC" });
const when = day => dateFormat.format(new Date(day));
const fmt = new Intl.NumberFormat("en-CA", {minimumFractionDigits:2,maximumFractionDigits:2});
const labels = { delay:"Posting delay", unresolved:"Unresolved", correction:"Correction needed" };

// The page and the budget preview use the same calculation. Bank cash and
// budget spending have different inclusion rules. Nothing leaves the tab.
export function checkFile(host, entries) {
  if (!entries.length) return;
  styles();
  host.innerHTML = '<details class="rc-inline"><summary>Check opening and closing balances</summary><div></div></details>';
  const details = host.firstElementChild;
  details.ontoggle = () => {
    if (details.open && !details.lastElementChild.firstChild)
      mount(details.lastElementChild, entries);
  };
}

export function statementView(root) {
  styles();
  root.innerHTML = `<div class="rc rc-page">
    <p class="rc-intro">Use fictional data only. Files stay in this tab. Opening a new statement clears the current review.</p>
    <div class="rc-toolbar">
      <span>Try an example</span>
      <div id="rcCases" role="group" aria-label="Fictional examples">
        <button data-case="missing">Missing transfer</button>
        <button data-case="complete">Complete file</button>
        <button data-case="offset">Offsetting errors</button>
        <button data-case="split">Same-day purchases</button>
        <button data-case="overlap">Competing charges</button>
        <button data-case="shifted">Posting delays</button>
        <button data-case="ofx">OFX vs CSV</button>
      </div>
      <input hidden type="file" accept=".csv,.ofx,.qfx,text/csv" aria-label="Statement to check" id="rcFile">
      <button class="primary" id="rcChoose">${icon("add")}Open CSV or OFX</button>
    </div>
    <div class="rc-examples"><a href="#reconcile/bank">Purchases</a>
      <a href="#reconcile/fills">Fills</a>
      <a href="#reconcile/portfolio">Portfolio</a>
      <a href="#reconcile/club">Club close</a>
      <a href="#reconcile/exposure">Order exposure</a>
      <a href="#reconcile" aria-current="page">CSV check</a></div>
    <div role="status" id="rcReading"></div><p role="alert" id="rcError"></p><div id="rcBook" aria-busy="false"></div>
    <details class="rc-guide"><summary>File formats and privacy</summary>
    <p>Use practice amounts only. Each file must cover one account. Enter the balances immediately before and after the file, separately for CAD and USD.</p>
    <p>For OFX or QFX, use one CAD or USD bank or card statement with posted transactions. Line numbers refer to transaction positions starting at 1. Dates use the bank’s calendar day. Enter balances yourself. Corrections, mixed currencies and investment accounts are unsupported.</p>
    <p>Open an RBC or Wealthsimple Cash export, or a CSV with Date (YYYY-MM-DD) and Amount (negative for money out). Separate positive Debit and Credit columns work too. Account Number or Account ID helps check the pair. Balance, Status and Currency are optional. Use one amount format per file. A single Amount (CAD) or Amount (USD) header sets the currency. Unlabelled amounts default to CAD unless a Currency column is present. Rows without a status count as posted. Pending rows are excluded.</p>
    <p>Use up to 5,000 rows and 500 KB. Keep dates in order, oldest or newest first. Statement checks and decisions stay in this tab until you leave. They never touch your budget. Keep downloads private. Only the first file contributes dates, totals, balances and the first mismatch to the report.</p>
    <a href="#budget">Open monthly plan</a></details>
  </div>`;
  const book = root.querySelector("#rcBook"), error = root.querySelector("#rcError");
  const file = root.querySelector("#rcFile"), buttons = root.querySelectorAll("[data-case]");
  let generation = 0;
  function setReading(active) {
    book.setAttribute("aria-busy", String(active));
    book.inert = active;
    book.hidden = active;
    root.querySelector("#rcReading").textContent = active ? "Reading statement…" : "";
  }
  function reset(choice) {
    setReading(false);
    error.textContent = "";
    book.replaceChildren();
    for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.case === choice);
    return ++generation;
  }
  const reviews = new Map(Object.keys(cases).map(k => [k, new Map()]));
  function sample(key, changed = false) {
    reset(key);
    mount(book, parseStatement(changed ? revised : cases[key]).entries, {
      standalone:true, example:key, reviews:reviews.get(key), changed,
      change:() => {
        sample(key, !changed);
        book.querySelector("#rcVerdict").focus();
      },
    });
  }
  for (const b of buttons) b.onclick = () => sample(b.dataset.case);
  root.querySelector("#rcChoose").onclick = () => file.click();
  file.onchange = async () => {
    const source = file.files[0];
    file.value = "";
    if (!source) return;
    const current = ++generation;
    // Keep the last good statement for recovery, but never offer its export
    // or decisions while the replacement file is still being read.
    setReading(true);
    error.textContent = "";
    try {
      if (source.size > cap) throw Error("Choose a file under 500 KB.");
      const input = await source.text();
      if (current !== generation || !root.isConnected) return;
      const { entries } = parseStatement(input);
      if (!entries.length) throw Error("No rows found. Choose a CSV with transactions.");
      reset(null);
      mount(book, entries, { standalone:true });
    } catch (e) {
      if (current === generation) error.textContent = e.message + " Previous statement kept.";
    } finally {
      if (current === generation && root.isConnected) setReading(false);
    }
  };
  sample(location.hash === "#reconcile/ofx" ? "ofx" : location.hash === "#reconcile/overlap" ? "overlap" : location.hash === "#reconcile/dates" ? "shifted" : location.hash === "#reconcile/split" ? "split" : "missing");
}

// Store decisions only for this statement session, keyed by the exact evidence
// on a day. Replacing the statement or leaving the page clears file reviews.
function reviewQueue(host, rows, reviews, renderRow) {
  host.innerHTML = `<div class="rc-inquiry">
    <div class="rc-day">
      <div class="rc-head"><h3></h3><div class="rc-nav"><button>Earlier</button><span></span><button>Later</button></div></div>
      <div class="rc-compare-lines"></div>
    </div>
    <section class="rc-review" aria-label="Review queue">
      <div class="rc-head"><h3>Review</h3><span></span></div>
      <p role="status" aria-atomic="true"></p>
      <div class="rc-actions">${Object.entries(labels).map(([id, label]) => `<button data-reason="${id}">${label}</button>`).join("")}
        <button id="rcUndo">${icon("undo")}Undo decision</button></div>
      <small>Notes stay in this tab. Balances never change.</small>
    </section>
  </div>`;
  const nav = host.querySelector(".rc-nav"), review = host.querySelector(".rc-review");
  const status = review.querySelector("p");
  let index = 0;
  function show() {
    const row = rows[index];
    host.querySelector(".rc-day h3").textContent = row.heading || "Unmatched entries";
    host.querySelector(".rc-compare-lines").innerHTML = renderRow(row);
    nav.hidden = rows.length === 1;
    nav.querySelector("span").textContent = `${index + 1} of ${rows.length}`;
    nav.firstChild.disabled = index === 0;
    nav.lastChild.disabled = index === rows.length - 1;
    const history = reviews.get(row.evidence);
    const current = history?.stack.at(-1);
    const choices = rows.map(d => reviews.get(d.evidence)?.stack.at(-1));
    const open = choices.filter(x => !x).length;
    const unresolved = choices.filter(x => x === "unresolved").length;
    const progress = !open && unresolved ? "All classified" : open + " unreviewed";
    review.querySelector("span").textContent = progress + (unresolved ? " · " + unresolved + " unresolved" : "");
    const previous = [...reviews.values()].find(s => s.dayKey === row.dayKey && s.stack.length);
    const reopened = !current && previous && row.dayKey ? "Reopened · Amounts changed. " : "";
    status.textContent = reopened + (labels[current] || "Awaiting review") +
      (history ? " · Revision " + history.version : "");
    function decide(reason) {
      if (rows[index] !== row || reviews.get(row.evidence) !== history || !host.isConnected) return;
      if (current === reason || (!reason && !current)) return;
      const stack = history?.stack ?? [];
      reviews.set(row.evidence, {
        dayKey: row.dayKey, version: (history?.version ?? 0) + 1,
        stack: reason ? [...stack, reason] : stack.slice(0, -1)
      });
      show();
    }
    for (const b of review.querySelectorAll("[data-reason]")) {
      b.setAttribute("aria-pressed", current === b.dataset.reason);
      b.onclick = () => decide(b.dataset.reason);
    }
    const undo = review.querySelector("#rcUndo");
    undo.disabled = !current;
    undo.onclick = () => decide(null);
  }
  nav.firstChild.onclick = () => { index--; show(); };
  nav.lastChild.onclick = () => { index++; show(); };
  show();
}

function mount(root, entries, options = {}) {
  const { standalone, example, changed } = options;
  const units = [...new Set(entries.map(e => e.unit))];
  const values = new Map(units.map(u => [u, example ? ["1000.00","1125.00"] : ["",""]]));
  const dates = entries.map(e => e.day).sort();
  const period = dates[0] === dates.at(-1) ? when(dates[0]) : when(dates[0]) + " – " + when(dates.at(-1));
  root.classList.add("rc");
  root.innerHTML = `
    ${standalone ? `<div id="rcBoth">
      <div id="rcVerdict" tabindex="-1" role="status" aria-atomic="true"></div>
      <div id="rcWindow"></div>
      <div id="rcQueue"></div>
      ${example === "split" ? `<div class="rc-switch"><span>${changed ? "Both amounts changed. The total stayed the same." : "Record a decision, then try the same total with different amounts."}</span><button id="rcRevision">${changed ? "Restore original" : "Try revised statement"}</button></div>` : ""}
    </div>` : ""}
    ${standalone && !example ? `<details id="rcCompare" class="rc-guide">
      <summary>Compare with a second CSV or OFX</summary>
      <p>Choose the same account, period and currency. Only posted dates, signed amounts and repeat counts are compared. Equal amounts can refer to different purchases.</p>
      <input hidden type="file" id="rcLedger" aria-label="Ledger CSV or OFX" accept=".csv,.ofx,.qfx,text/csv">
      <button id="rcPair">Open ledger CSV or OFX</button>
      </details>` : ""}
    <div class="rc-main">
      <div class="rc-sheet">
        <div class="rc-head"><div><h2>${example ? "Example statement" : "Statement balances"}</h2><small>${period}</small></div>
          <label>Currency<select id="rcUnit"></select></label>
        </div>
        <div class="rc-inputs">
          <label>Opening balance<input id="rcOpen" type="text" inputmode="text" placeholder="Before first row" autocomplete="off" maxlength="16"></label>
          <label>Closing balance<input id="rcEnd" type="text" inputmode="text" placeholder="After last row" autocomplete="off" maxlength="16"></label>
        </div>
        <div class="rc-answers" role="status" aria-live="polite" aria-atomic="true"></div>
      </div>
      <div class="rc-steps"></div>
    </div>
    <div class="rc-footer"><button id="rcDownload">${icon("save")}Download statement only</button>
      <span>JSON · First file only. Excludes the ledger and review notes.</span></div>`;
  const get = s => root.querySelector(s);
  const unit = get("#rcUnit"), opening = get("#rcOpen"), closing = get("#rcEnd");
  const answer = get(".rc-answers"), trace = get(".rc-steps"), download = get("#rcDownload");
  for (const name of units) unit.add(new Option(name, name));
  const money = n => n == null ? "—" : (n < 0 ? "−" : "") + (unit.value === "CAD" ? "C$" : "US$") + fmt.format(Math.abs(n)/100);
  if (get("#rcRevision")) get("#rcRevision").onclick = options.change;

  let other = example ? parseBank(example === "overlap" ? crowdedLedger : example === "shifted" ? lagLedger : example === "split" ? twins : cases.complete).entries : null;
  let pendingRead = 0, reading = false, readError = "", confirmed = false;
  let reviews = options.reviews ?? new Map();
  const comparison = get("#rcCompare"), queue = get("#rcQueue"), verdict = get("#rcVerdict");
  const setVerdict = (title, detail, state, gap = "") => {
    verdict.dataset.state = state;
    verdict.innerHTML = `<div class="rc-title">
      <div class="rc-symbol">${icon(state === "ok" ? "check" : "compare")}</div>
      <div><h2><strong></strong></h2><p></p></div>
      </div>${gap ? '<div class="rc-gap"><span>Closing difference</span><b></b></div>' : ""}`;
    verdict.querySelector("strong").textContent = title;
    verdict.querySelector("p").textContent = detail;
    if (gap) verdict.querySelector("b").textContent = gap;
  };
  function postings(day) {
    const side = (label, data, values) => {
      const render = ([amount, n]) => `<b>${money(amount)}${n > 1 ? " × " + n : ""}</b>`;
      const rest = values.length > 3 ? `<details><summary>All ${data.count} unmatched</summary><div class="rc-many" role="group" tabindex="0" aria-label="${label} unmatched amounts">${values.map(render).join("")}</div></details>` : "";
      return `<div class="rc-side"><div>${label}<small>${data.count} unmatched</small></div>
        <div>${data.count ? values.slice(0,3).map(render).join("") : "<small>No extra entries</small>"}${rest}</div></div>`;
    };
    return `<small class="rc-date">Posted ${day.date}</small>` + side("Statement", day.left, day.amounts[0]) + side("Ledger", day.right, day.amounts[1]);
  }
  function showComparison(r) {
    if (!standalone) return;
    queue.replaceChildren();
    const windowHost = get("#rcWindow");
    windowHost.replaceChildren();
    const gap = r?.difference == null ? "" : money(r.difference);
    if (reading) return setVerdict("Checking ledger…", "The files stay in this tab.", "waiting");
    if (readError) {
      setVerdict("Ledger unavailable", readError, "warn", gap);
      if (other) {
        const keep = document.createElement("button");
        keep.textContent = "Return to previous ledger";
        keep.onclick = () => { readError = ""; update(); verdict.focus(); };
        queue.append(keep);
      }
      return;
    }
    const identity = other && (example ? "same" : accountScope(entries, other));
    if (identity === "different")
      return setVerdict("Different accounts", "The identifiers or account types disagree. Choose a ledger for the same account.", "warn", gap);
    if (identity === "unknown" && !confirmed) {
      setVerdict("Confirm the account", "An account ID is missing or unclear. Check that both files cover the same account and dates.", "warn", gap);
      const confirm = document.createElement("button");
      confirm.textContent = "Same account and dates";
      confirm.id = "rcConfirm";
      confirm.onclick = () => { confirmed = true; update(); verdict.focus(); };
      queue.append(confirm);
      return;
    }

    const scope = identity === "unknown" ? "Account confirmed manually. " : "";
    if (other) {
      try {
        const a = r ?? reconcile(entries, unit.value, null, null);
        const b = reconcile(other, unit.value, null, null);
        if (!a.count || !b.count) throw Error("Both files need posted rows in " + unit.value + ".");
        const diff = comparePostings(a,b);
        if (!example || ["shifted","overlap","ofx"].includes(example)) showWindow(windowHost, a, b, money, Boolean(example));
        if (diff.length) {
          const n = diff.reduce((sum, d) => sum + d.left.count, 0);
          const m = diff.reduce((sum, d) => sum + d.right.count, 0);
          const days = diff.length === 1 ? "1 date differs" : diff.length + " dates differ";
          const caption = example === "ofx" ? "Same balance, different charges" : example === "overlap" ? "Two purchases need the same ledger row" : example === "shifted" ? "Three equal charges, different dates" : example === "split" ? "2 purchases differ" : example === "missing" ? "Missing transfer" : days;
          const message = example === "ofx" ? "The OFX statement shows C$40 and C$35. The CSV ledger shows C$50 and C$25. Both close at C$1,125." : example === "overlap" ? "Every C$25 charge has a possible match within two days. See why they cannot all pair at once." : example === "shifted" ? "Both files show three C$25 purchases. Two dates differ on each side. Check whether a posting delay could explain them." : example === "split"
            ? `The purchases total C$25 in both files. The statement shows ${changed ? "C$11 and C$14" : "C$5 and C$20"}. The ledger shows C$12.50 twice.`
            : example === "missing"
              ? "The ledger lists a C$50 transfer on May 5. The statement leaves it out."
              : `${n} unmatched in the statement and ${m} in the ledger. ${r?.difference === 0 ? "The closing balance still agrees." : ""}`;
          setVerdict(caption, scope + message, "warn", gap);
          if (caption !== days) {
            const count = document.createElement("span");
            count.textContent = days;
            verdict.querySelector(".rc-title h2").append(count);
          }
          reviewQueue(queue, diff, reviews, postings);
          return;
        }
      } catch (e) {
        return setVerdict("Check your files", e.message, "warn", gap);
      }
    }
    if (!r) return setVerdict("Check the balance fields", answer.textContent, "warn");
    if (r.state === "difference") {
      const detail = (other ? "Posted amounts agree. " : "") + describe(r);
      const issue = {
        heading:r.firstGap ? "Running balance" : "Closing balance",
        evidence: JSON.stringify(["balance.v1", unit.value, r.opening, r.closing, r.firstGap])
      };
      setVerdict("Balance needs review", scope + detail, "warn", gap);
      reviewQueue(queue, [issue], reviews, () => `
        <div class="rc-side">Calculated<b>${money(r.firstGap?.expected ?? r.computed)}</b></div>
        <div class="rc-side">Statement<b>${money(r.firstGap?.balance ?? r.closing)}</b></div>`);
    } else if (other) {
      setVerdict("Daily activity agrees", scope + "Posted dates, amounts and counts match. " +
        (r.state === "balanced" ? "All statement balances agree." : "Statement balances need a separate check."), "ok", gap);
    } else {
      setVerdict("Statement only", "Check your balances or add a ledger to compare individual postings.", "waiting", gap);
    }
  }

  if (comparison) {
    const file = get("#rcLedger");
    get("#rcPair").onclick = () => file.click();
    file.onchange = async () => {
      const source = file.files[0];
      file.value = "";
      if (!source) return;
      const previous = other;
      reading = true;
      readError = "";
      const current = ++pendingRead;
      update();
      try {
        if (source.size > cap) throw Error("Choose a file under 500 KB.");
        const input = await source.text();
        if (!root.isConnected || current !== pendingRead || !comparison.isConnected) return;
        const next = parseStatement(input).entries;
        if (!next.length) throw Error("No rows found. Choose a CSV with transactions.");
        other = next;
        confirmed = false;
        // Never carry decisions between unknown or mismatched scopes.
        if (!previous || accountScope(previous, other) !== "same") reviews = new Map();
        get("#rcPair").textContent = "Replace ledger CSV or OFX";
      } catch (error) {
        if (current !== pendingRead || !comparison.isConnected) return;
        readError = error.message;
      }
      reading = false;
      update();
      verdict.focus();
    };
  }

  const describe = r => {
    if (r.firstGap) return `Row ${r.firstGap.line} is the first mismatch. Expected ${money(r.firstGap.expected)}, found ${money(r.firstGap.balance)}.${r.difference === 0 ? " The ending totals agree, but a running balance differs." : ""}`;
    if (!r.count) return "There are no posted rows in this currency.";
    if (r.difference != null && r.difference !== 0) return `The calculated balance is ${money(Math.abs(r.difference))} ${r.difference > 0 ? "above" : "below"} the statement close. Check for missing or repeated rows.`;
    if (r.state === "unverified") return "Enter both balances for the full file in this currency. Include all posted transfers and credits.";
    if (!r.ordered) return "The totals agree. Row order is ambiguous, so individual balances were not checked.";
    if (r.state === "totals") return "The totals agree. Some or all rows have no running balance to compare.";
    return "All supplied balances agree. Equal and opposite omissions can still go undetected.";
  };
  function update() {
    values.set(unit.value, [opening.value, closing.value]);
    download.disabled = true;
    download.onclick = null;
    trace.replaceChildren();
    let r;
    try {
      r = reconcile(entries, unit.value, readBalance(opening.value), readBalance(closing.value));
    } catch (error) {
      answer.dataset.state = "difference";
      answer.textContent = error.message;
      showComparison(null);
      return;
    }
    showComparison(r);
    const states = { balanced: "Balances agree", difference:"Needs review", totals:"Totals agree only", unverified:"Unverified" };
    const delta = r.difference;
    answer.dataset.state = r.state;
    answer.innerHTML = `<div class="rc-outcome"><b>${states[r.state]}</b><strong>${delta == null ? "—" : money(delta)}</strong></div>
      <small>Calculated close minus statement close</small><p>${describe(r)}</p>
      <dl>${[["Money in",r.credits],["Money out",r.debits],["Calculated close",r.computed]].map(([label,value])=>`<div><dt>${label}</dt><dd>${money(value)}</dd></div>`).join("")}</dl>`;
    trace.innerHTML = `<div class="rc-head"><h2>Balance trail</h2><span>${r.count} posted · ${r.pending} pending · ${r.checked} checked</span></div>
    <div class="rc-lines"></div><div class="rc-nav"><button>Previous</button><span></span><button>Next</button></div>
    ${r.firstGap ? `<div class="rc-explain"><b>Row ${r.firstGap.line} is off by ${money(Math.abs(r.firstGap.delta))}</b>
      <p>Each row starts from the last supplied balance. A missing entry can explain a later mismatch.</p></div>` : ""}`;
    const rows = get(".rc-lines"), nav = trace.querySelector(".rc-nav");
    const size = 10;
    let page = Math.max(0, Math.floor(r.trace.findIndex(x => x.line === r.firstGap?.line)/size));
    function showPage() {
      const start = page * size;
      rows.innerHTML = r.trace.slice(start,start+size).map(row => {
        const bad = row.expected !== null && row.balance !== null && row.expected !== row.balance;
        return `<div class="rc-line${bad ? " rc-break" : ""}"><div><b>Row ${row.line}${bad ? " · Mismatch" : ""}</b><small>${row.day}</small></div>
          <div><small>Change</small>${money(row.amount)}</div><div><small>Expected</small>${money(row.expected)}</div>
          <div><small>File balance</small>${money(row.balance)}</div></div>`;
      }).join("");
      nav.hidden = r.count <= size;
      nav.firstElementChild.disabled = !page;
      nav.lastElementChild.disabled = start + size >= r.count;
      nav.querySelector("span").textContent = `${start+1}–${Math.min(r.count,start+size)} of ${r.count}`;
    }
    nav.firstElementChild.onclick = () => { page--; showPage(); };
    nav.lastElementChild.onclick = () => { page++; showPage(); };
    showPage();
    download.disabled = !r.count;
    download.onclick = () => {
      const { trace: omit, ...totals } = r;
      const report = { schema:"myfinance.statement.v1", scope:"statement-only",
        example:Boolean(example), amounts:"integer cents", ...totals };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
      a.download = `MyFinance-check-${unit.value}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
  opening.oninput = closing.oninput = update;
  unit.onchange = () => {
    [opening.value, closing.value] = values.get(unit.value);
    update();
  };
  unit.onchange();
}
