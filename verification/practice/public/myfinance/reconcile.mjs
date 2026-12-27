import { parseBank, cap } from "./bank-file.mjs";
import { reconcile, readBalance, comparePostings } from "./reconciliation.mjs";

const base = "Date,Amount,Balance,Category\n2027-05-02,200,1200,Income\n";
const purchase = "2027-05-07,-25,1125,Groceries";
const funded = base + "2027-05-05,-50,1150,Transfer\n";
const twins = funded + "2027-05-07,-12.50,1137.50,Groceries\n2027-05-07,-12.50,1125,Groceries";
const cases = {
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
  css.href = "/myfinance/reconcile.css?v=46";
  document.head.append(css);
}

// The page and the budget preview use the same calculation. Bank cash and
// budget spending have different inclusion rules. No data is sent to a server.
export function checkFile(host, entries) {
  if (!entries.length) return;
  styles();
  host.innerHTML = '<details class="rc-inline"><summary>Check opening and closing balances</summary><div></div></details>';
  const details = host.firstElementChild;
  details.ontoggle = () => {
    if (details.open && !details.lastElementChild.firstChild)
      mount(details.lastElementChild, entries, false);
  };
}

export function statementView(root) {
  styles();
  root.innerHTML = `<div class="rc">
    <div class="rc-toolbar">
      <div><h2>Does the statement add up?</h2><p>Compare posted cash movements with the closing balance. This check leaves your budget unchanged.</p></div>
      <input hidden type="file" accept=".csv,text/csv" aria-label="Statement to check" id="rcFile">
      <button class="primary" id="rcChoose">Open CSV</button>
    </div>
    <div id="rcCases" role="group" aria-label="Fictional examples"><strong>Examples</strong>
      <button data-case="missing">Missing transfer</button>
      <button data-case="complete">Complete file</button>
      <button data-case="offset">Offsetting errors</button>
      <button data-case="split">Same-day purchases</button>
    </div>
    <p role="alert" id="rcError"></p><div id="rcBook"></div>
    <details class="rc-guide"><summary>File formats and privacy</summary>
    <p>Use one account per file. Enter the posted balances immediately before and after the entire file, separately for CAD and USD. Use practice amounts only. No currency conversion, account sign-in or upload is needed.</p>
    <p>Use RBC or Wealthsimple Cash exports, or CSV with Date (YYYY-MM-DD), Amount (negative for money out) or separate positive Debit and Credit columns. Balance, Status and Currency are optional. Currency defaults to CAD. A missing status means posted. Rows marked pending are excluded.</p>
    <p>Use up to 5,000 rows and 500 KB. Keep dates in order, oldest or newest first. The files stay in this tab. The report covers only the first file. Navigating away clears the check. A downloaded report includes dates, totals, balances and the first mismatch. Keep it private.</p>
    <a href="#budget">Open monthly plan</a></details>
  </div>`;
  const book = root.querySelector("#rcBook"), error = root.querySelector("#rcError");
  const file = root.querySelector("#rcFile"), buttons = root.querySelectorAll("[data-case]");
  let generation = 0;
  function reset(choice) {
    error.textContent = "";
    book.replaceChildren();
    for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.case === choice);
    return ++generation;
  }
  const reviews = new Map(Object.keys(cases).map(k=>[k,new Map()]));
  function sample(key) {
    reset(key);
    mount(book, parseBank(cases[key]).entries, true, true, key === "split" ? twins : cases.complete, reviews.get(key));
  }
  for (const b of buttons) b.onclick = () => sample(b.dataset.case);
  root.querySelector("#rcChoose").onclick = () => file.click();
  file.onchange = async () => {
    const source = file.files[0];
    file.value = "";
    if (!source) return;
    const current = reset(null);
    try {
      if (source.size > cap) throw Error("Choose a file under 500 KB.");
      const input = await source.text();
      if (current !== generation || !root.isConnected) return;
      const { entries } = parseBank(input);
      if (!entries.length) throw Error("No rows found. Choose a CSV with transactions.");
      mount(book, entries, false, true);
    } catch (e) {
      if (current === generation) error.textContent = e.message;
    }
  };
  sample("missing");
}

function mount(root, entries, example, standalone = false, reference, reviews) {
  const units = [...new Set(entries.map(e => e.unit))];
  const values = new Map(units.map(u => [u, example ? ["1000.00","1125.00"] : ["",""]]));
  const dates = entries.map(e => e.day).sort();
  root.classList.add("rc");
  root.innerHTML = `<div class="rc-head"><strong>${example ? "Fictional account" : "Statement file"} · ${dates[0]}${dates.at(-1) === dates[0] ? "" : " – " + dates.at(-1)}</strong>
    <label>Currency <select id="rcUnit"></select></label></div>
    <div class="rc-sheet">
      <div class="rc-inputs">
        <label>Opening balance<input id="rcOpen" type="text" inputmode="text" placeholder="Before earliest date" autocomplete="off" maxlength="16"></label>
        <label>Closing balance<input id="rcEnd" type="text" inputmode="text" placeholder="After latest date" autocomplete="off" maxlength="16"></label>
      </div>
      <div class="rc-answers" role="status" aria-live="polite" aria-atomic="true"></div>
    </div>
    <div class="rc-steps"></div>
    ${standalone ? `<details id="rcCompare" class="rc-guide"${example ? " open" : ""}>
      <summary>${example ? "Compare with the complete ledger" : "Compare with a second CSV"}</summary>
      ${example ? "" : '<p>Choose a ledger for the same account and dates. Use the same column formats and signs. Only the selected currency is compared. Both files stay in this tab.</p><input hidden type="file" id="rcLedger" aria-label="Ledger CSV" accept=".csv,text/csv"><button id="rcPair">Open ledger CSV</button>'}
      <div role="status" id="rcBoth"></div></details>` : ""}
    <div class="rc-footer"><button id="rcDownload">Download statement check</button>
      <span>Local calculation · posted rows only</span></div>`;
  const get = s => root.querySelector(s);
  const unit = get("#rcUnit"), opening = get("#rcOpen"), closing = get("#rcEnd");
  const answer = get(".rc-answers"), trace = get(".rc-steps"), download = get("#rcDownload");
  for (const name of units) unit.add(new Option(name, name));
  const fmt = new Intl.NumberFormat("en-CA", {minimumFractionDigits:2,maximumFractionDigits:2});
  const money = n => n == null ? "—" : (n < 0 ? "−" : "") + (unit.value === "CAD" ? "C$" : "US$") + fmt.format(Math.abs(n)/100);
// The optional second file is evaluated independently of opening/closing
  // claims. It contributes nothing to the statement-only report.
  let other = example ? parseBank(reference).entries : null;
  let pendingRead = 0;
  const comparison = get("#rcCompare");
  function showComparison() {
    if (!comparison) return;
    const selected = unit.value;
    const detail = get("#rcBoth");
    if (!other) { detail.replaceChildren(); return; }
    try {
      const a = reconcile(entries, selected, null, null);
      const b = reconcile(other, selected, null, null);
      if (!a.count || !b.count) throw Error("Both files need posted rows in " + selected + ".");
      const diff = comparePostings(a, b);
      const caption = diff.length
        ? `${diff.length} ${diff.length === 1 ? "date differs" : "dates differ"} · ${diff[0].date} first`
        : "Daily activity agrees";
      const extra = side => side.count ? side.count + " unmatched, including " + money(side.first) : "No unmatched entries on this side";
      const stats = day => day
        ? `${day.count} posted · ${money(day.credits)} in · ${money(day.debits)} out`
        : "No postings";
      detail.innerHTML = `<strong>${caption}</strong>`;
      if (diff.length) {
        const list = document.createElement("div");
        const nav = document.createElement("div");
        nav.className = "rc-nav";
        nav.innerHTML = "<button>Earlier</button><span></span><button>Later</button>";
        let index = 0;
        const review = document.createElement("section");
        if (reviews) {
          review.className = "rc-review";
          review.setAttribute("aria-label", "Review queue");
          review.innerHTML = `<div class="rc-head"><strong>Review queue</strong><span></span></div>
            <p role="status"></p><div class="rc-actions">
            <button data-reason="delay">Posting delay</button>
            <button data-reason="unresolved">Unresolved</button>
            <button data-reason="correction">Correction needed</button>
            <button id="rcUndo">Undo decision</button></div>
            <small>Fictional decisions stay here until you leave. Flag a correction to follow up. Balances stay unchanged.</small>`;
        }
        function showReview(date) {
          if (!reviews) return;
          const history = reviews.get(date) || [];
          const label = {delay:"Posting delay", unresolved:"Unresolved", correction:"Correction needed"};
          const current = history.at(-1);
          review.querySelector("span").textContent = diff.filter(d => !reviews.get(d.date)?.length).length + " unreviewed";
          const status = review.querySelector("p");
          status.textContent = date + " · " + (label[current] || "Awaiting review");
          const apply = reason => {
            if ((reviews.get(date) || history) !== history) {
              status.textContent = "This decision changed. Reopen this date before editing.";
              return;
            }
            if (current === reason) return;
            reviews.set(date, reason ? [...history,reason] : history.slice(0,-1));
            showReview(date);
          };
          for (const button of review.querySelectorAll("[data-reason]")) {
            const reason = button.dataset.reason;
            button.setAttribute("aria-pressed", current === reason);
            button.onclick = () => apply(reason);
          }
          const undo = review.querySelector("#rcUndo");
          undo.disabled = !current;
          undo.onclick = () => apply(null);
        }
        function showDay() {
          const day = diff[index];
          list.innerHTML = `<b>${day.date}</b><p>Statement · ${stats(day.statement)}</p><p>${extra(day.left)}</p><p>Ledger · ${stats(day.ledger)}</p><p>${extra(day.right)}</p>`;
          showReview(day.date);
          nav.querySelector("span").textContent = (index + 1) + " of " + diff.length;
          nav.firstChild.disabled = index === 0;
          nav.lastChild.disabled = index === diff.length - 1;
        }
        nav.firstChild.onclick = () => { index--; showDay(); };
        nav.lastChild.onclick = () => { index++; showDay(); };
        detail.append(list);
        if (diff.length > 1) detail.append(nav);
        if (reviews) detail.append(review);
        showDay();
      }
      if (reference === twins && diff.length) {
        const note = document.createElement("p");
        note.textContent = "Both files show two purchases totalling C$25. The statement shows C$5 and C$20. The ledger shows C$12.50 twice.";
        detail.append(note);
      }
      const hint = document.createElement("p");
      hint.textContent = "Compared posted dates, signed amounts and repeat counts in " + selected + ". Equal amounts on a date can still refer to different purchases.";
      detail.append(hint);
    } catch (error) {
      detail.textContent = error.message;
    }
  }
  if (comparison && !example) {
    const file = get("#rcLedger");
    get("#rcPair").onclick = () => file.click();
    file.onchange = async () => {
      const source = file.files[0];
      file.value = "";
      if (!source) return;
      other = null;
      const current = ++pendingRead;
      get("#rcBoth").textContent = "Checking ledger…";
      try {
        if (source.size > cap) throw Error("Choose a file under 500 KB.");
        const input = await source.text();
        if (!root.isConnected || current !== pendingRead || !comparison.isConnected) return;
        other = parseBank(input).entries;
        showComparison();
      } catch (error) {
        if (current === pendingRead && comparison.isConnected) get("#rcBoth").textContent = error.message;
      }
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
      return;
    }
    const labels = { balanced: "Balances agree", difference:"Needs review", totals:"Totals agree only", unverified:"Unverified" };
    const delta = r.difference;
    answer.dataset.state = r.state;
    answer.innerHTML = `<div class="rc-outcome"><b>${labels[r.state]}</b><strong>${delta == null ? "—" : money(delta)}</strong></div>
      <small>Calculated close minus statement close</small><p>${describe(r)}</p>
      <dl>${[["Money in",r.credits],["Money out",r.debits],["Calculated close",r.computed]].map(([label,value])=>`<div><dt>${label}</dt><dd>${money(value)}</dd></div>`).join("")}</dl>`;
    trace.innerHTML = `<div class="rc-head"><h3>Balance trail</h3><span>${r.count} posted · ${r.pending} pending · ${r.checked} checked</span></div>
    <div class="rc-lines"></div><div class="rc-nav"><button>Previous</button><span></span><button>Next</button></div>`;
    const rows = get(".rc-lines"), nav = get(".rc-nav");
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
      const report = { schema:"myfinance.statement.v1", example, amounts:"integer cents", ...totals };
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
    showComparison();
    update();
  };
  unit.onchange();
}
