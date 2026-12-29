import {
  reviewClose,
  example,
  workshop,
  encodeClose,
  decodeClose,
  exposure,
  serializeRows,
  parseRows,
  header,
  maxBytes,
} from "./close-model.mjs";

const money = (cents) =>
  (cents < 0 ? "−" : "") +
  "C$" +
  (Math.abs(cents) / 100).toLocaleString("en-CA", {
    minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
const margin = (cents) =>
  cents < 0 ? money(-cents) + " short" : cents === 0 ? "Exact fit" : money(cents) + " left";
const quantity = (n) => n.toLocaleString("en-CA");
const verdict = {
  fits: "Fits in every case",
  short: "Short in every case",
  depends: "Check the payment first",
  unknown: "More records needed",
};
const ids = (list) => list.map((c) => c.id).join(", ") || "None";
const cashRange = (result) =>
  result.low === result.high ? money(result.low) : money(result.low) + " to " + money(result.high);
const choices = [
  ["", "Unverified"],
  ["ANY", "A claim, ID unknown"],
  ["NONE", "Unrelated"],
];
const nav = {
  club: "Club close",
  exposure: "Order exposure",
  bank: "Purchases",
  fills: "Fills",
  portfolio: "Portfolio",
};
function download(name, body, type) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([body], { type }));
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

export function closeView(root, view) {
  if (!document.getElementById("closeStyle")) {
    const sheet = document.createElement("link");
    sheet.id = "closeStyle";
    sheet.rel = "stylesheet";
    sheet.href = "/myfinance/close.css?v=62";
    document.head.append(sheet);
  }
  root.innerHTML = `<div id="closeReview" class="cv">
    <nav class="cv-nav" aria-label="Review tools">
      ${Object.entries(nav)
        .map(
          ([key, title]) =>
            `<a href="#reconcile/${key}" ${view === key ? 'aria-current="page"' : ""}>${title}</a>`,
        )
        .join("")}
      <a href="#reconcile">CSV check</a>
    </nav><div id="cvBody"></div></div>`;
  const body = root.querySelector("#cvBody");
  if (view === "club") club(body);
  else paper(body);
}

function field(id, label, value, mode = "decimal") {
  return `<label>${label}<input type="text" inputmode="${mode}" id="${id}" autocomplete="off" spellcheck="false" value="${value}"></label>`;
}

// IDs written into markup pass the ASCII alias validation in parseRows. All
// untrusted CSV text goes through textarea.value and never through innerHTML.
function comparison(result) {
  const { low, high, posted, proposed, lower, upper } = result;
  const sides =
    low === high
      ? [[lower, "After claims"]]
      : [
          [lower, "Least left"],
          [upper, "Most left"],
        ];
  const length = Math.max(Math.abs(low - proposed), Math.abs(high - proposed), 1);
  return `<div class="cv-proof">
    <h3>What would remain?</h3>
    <p>Posted balance ${money(posted)}. Reserve only the unpaid claims.</p>
    ${sides
      .map(([caseData, title]) => {
        const amount = posted - caseData.reserve,
          extra = amount - proposed;
        return `<div class="cv-outcome">
        <div class="cv-pair"><strong>${title}</strong><span>${money(caseData.reserve)} reserved</span></div>
        <div class="cv-pair"><b>${money(amount)}</b><strong class="${extra < 0 ? "cv-short" : "cv-fit"}">${margin(extra)}</strong></div>
        <div class="cv-scale" aria-hidden="true"><i class="${extra < 0 ? "cv-before" : "cv-after"}" style="width:${(Math.abs(extra) * 50) / length}%"></i></div>
        <p>Unpaid in this example · ${ids(caseData.unpaid)}</p>
      </div>`;
      })
      .join("")}
    <p class="cv-caption">Centre mark · ${money(proposed)} commitment</p>
  </div>`;
}

function nextRecord(result) {
  const { question: q, debits, status } = result;
  if (!q) {
    const matched = debits.filter((d) => d.match);
    return `<div class="cv-next"><h3>${matched.length ? "References recorded" : "No matching debit"}</h3>
      <p>${
        matched.length
          ? "The posted balance already reflects these debits. Only outstanding claims need a reserve."
          : "No posted debit can cover a listed claim under these rules. Reserve all of them."
      }</p>
      ${matched.map((d) => `<div class="cv-pair"><strong>${d.id} · ${money(d.cents)}</strong> ${d.match === "NONE" ? "Unrelated" : "Paid claim " + d.match}</div>`).join("")}
      <button data-inspect>Review references</button></div>`;
  }
  const d = q.debit,
    options = q.options;
  return `<div class="cv-next">
    <h3>${q.yes ? "What did " + d.id + " pay for?" : "Which claim did " + d.id + " settle?"}</h3>
    <p>Check the ${money(d.cents)} debit on ${d.date}. ${
      !q.yes
        ? "The amount is settled. The reference does not name a claim yet."
        : status === "depends"
          ? q.rank === 2
            ? "Its reference settles the decision."
            : q.rank === 1
              ? "One answer settles the decision."
              : "This narrows the range. Other payments may still matter."
          : "The payment can change who is owed, even when the decision stays the same."
    }</p>
    ${
      q.yes
        ? `<div class="cv-branches">
      <div class="cv-pair"><span>Paid a claim</span><strong>${cashRange(q.yes)}</strong></div>
      <div class="cv-pair"><span>Unrelated</span><strong>${cashRange(q.no)}</strong></div>
    </div>`
        : ""
    }
    <div class="cv-choice" role="group" aria-label="Evidence for debit ${d.id}">
      ${
        options.length <= 4
          ? options
              .map((c) => `<button data-debit="${d.id}" data-reference="${c.id}">Claim ${c.id}</button>`)
              .join("")
          : "<button data-inspect>Choose a claim</button>"
      }
      ${q.yes ? `<button data-debit="${d.id}" data-reference="NONE">Unrelated</button>` : ""}
      ${q.yes ? `<button class="cv-link" data-debit="${d.id}" data-reference="ANY">Paid a claim, ID unknown</button>` : ""}
    </div>
    <p>${!q.yes && options.length > 1 ? "Several claims fit. The example shows one possible assignment." : "Only record what the payment reference confirms."}</p>
  </div>`;
}

function books(result) {
  const { debits, claims, lower, upper, low, high } = result;
  const assignment = (w, d) => (w.paid.has(d.id) ? "Claim " + w.paid.get(d.id) : "Unrelated");
  const rows = debits
    .map((d) => {
      const options = claims.filter((c) => c.date <= d.date && c.cents === d.cents);
      const labels = [...choices, ...options.map((c) => [c.id, "Claim " + c.id])];
      return `<li><div><strong>${d.id} · ${money(d.cents)}</strong><p>${d.date} · Eligible claims · ${ids(options)}</p></div>
      <div class="cv-assign"><span>${money(low)} case</span><strong>${assignment(lower, d)}</strong></div>
      ${low !== high ? `<div class="cv-assign"><span>${money(high)} case</span><strong>${assignment(upper, d)}</strong></div>` : ""}
      <label>Debit ${d.id} reference<select data-match="${d.id}">${labels
        .map(
          ([key, label]) => `<option value="${key}" ${key === d.match ? "selected" : ""}>${label}</option>`,
        )
        .join("")}</select></label>
    </li>`;
    })
    .join("");
  return `<details class="cv-shelf" id="cvBooks"><summary>Review ${claims.length} claim${claims.length === 1 ? "" : "s"} and ${debits.length} debit${debits.length === 1 ? "" : "s"}</summary>
    <p>Each balance shows one possible explanation. The same total may have other explanations. Only the reference column records evidence. Choose Unverified to withdraw a reference.</p>
    <ul class="cv-ledger">${rows || "<li>No posted debits in these records.</li>"}</ul>
    <h3>Claims · ${result.account} account</h3>
    <ul class="cv-claims">${claims.map((c) => `<li class="cv-pair"><strong>${c.id} · ${c.date}</strong><span>${money(c.cents)}</span></li>`).join("")}</ul>
    <p>Only a debit on or after the claim date, in the same account and currency for the exact amount, can count. Only one debit can pay each claim. Other debits may be unrelated.</p>
  </details>`;
}

function club(root) {
  root.innerHTML = `<div class="cv-intro">
      <div><h2>Can the club commit another <span id="cvTarget">C$1,000</span>?</h2>
        <p id="cvLabel"></p></div>
      <div class="cv-choice"><button id="cvEdit">Edit records</button><button id="cvReset">Reset example</button></div>
    </div>
    <div id="cvAnswer" aria-live="polite" aria-atomic="true" tabindex="-1"></div>
    <div id="cvReview"></div>
    <p role="alert" id="cvAlert"></p>
    <details class="cv-shelf" id="cvInputs">
      <summary>Enter amounts or open a CSV</summary>
      <form id="cvForm" autocomplete="off">
        <div class="cv-fields">
          ${field("cvPosted", "Posted balance in CAD", "1120")}
          ${field("cvProposed", "New commitment in CAD", "1000")}

        </div>
        <p>Use one fictional CAD account with no restrictions. The posted balance already includes all listed debits. Include every obligation, even if it may have been paid.</p>
        <div class="cv-pair"><strong id="cvAccount"></strong><button id="cvFresh" type="button" class="cv-link">Start fresh</button></div>
        <div id="cvRows"></div>
        <div class="cv-choice"><button id="cvAddClaim" type="button">Add claim</button><button id="cvAddDebit" type="button">Add debit</button></div>
        <p>Use a unique ID for each row. For a debit, enter the claim ID only if the payment reference confirms it. Leave it blank if unsure.</p>
          <label>Evidence<select id="cvScope">
            <option value="complete">All obligations known, one payment each</option>
            <option value="incomplete">Incomplete or restricted funds</option>
            <option value="grouped">Split or bundled payments</option>
          </select></label>
        <div class="cv-choice"><button type="submit" class="primary">Check records</button>
          <button type="button" id="cvUpload">Open CSV</button>
          <button type="button" id="cvTemplate">Download example</button></div>
        <input type="file" hidden accept=".csv,text/csv" id="cvFile">
        <p id="cvFileNote" role="status"></p>
        <p role="alert" id="cvInputError"></p>
        <details id="cvRaw"><summary>Paste CSV or view the format</summary>
        <label>Claim and debit rows<textarea id="cvCsv" rows="5" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea></label>
        <p>Columns · ${header}</p>
        <p>Use claim or debit, a unique ID, the same account code, CAD, YYYY-MM-DD and a positive dollar amount. Use codes up to 20 characters. No names, bank details, quotes or extra columns. Up to 80 distinct rows and 32 KB.</p>
        <p>Leave match blank for claims and unverified debits. On confirmed debits, enter a claim ID, ANY for an unidentified claim, or NONE for an unrelated payment. Repeating the same ID and details counts once.</p>
        </details>
      </form>
    </details>
    <div class="cv-end"><div><h3>Pass the review to another officer</h3>
      <p>JSON includes your amounts, codes, dates and references. Opening a file replaces this review and recalculates the result. Keep the file private.</p></div>
      <div class="cv-choice"><button class="primary" id="cvSave">Save handoff</button><button id="cvRead">Open handoff</button></div>
      <input id="cvJson" type="file" accept=".json,application/json" hidden>
      <p id="cvHandoffStatus" role="status"></p>
    </div>
    <div class="cv-choice"><button class="cv-link" id="cvWorkshop">Try a second event</button><span>Find the reference that matters most across two payments.</span></div>
    <p class="cv-note">Practice only. This check cannot authorize spending. Leaving this page clears the review. Files you download stay on your device.</p>`;
  const el = (id) => root.querySelector("#cv" + id);
  let state,
    result,
    token = 0,
    origin = "Fictional example";
  const get = () => ({
    posted: el("Posted").value.trim(),
    proposed: el("Proposed").value.trim(),
    scope: el("Scope").value,
    csv: el("Csv").value,
  });
  // The table and CSV are two views of one draft. Rebuild controls only on
  // a file change or row operation so typing keeps its caret and focus.
  function rowEditor() {
    const table = el("Rows");
    table.replaceChildren();
    try {
      const { account, claims, debits, repeated } = parseRows(el("Csv").value);
      table.dataset.account = account;
      for (const r of [...claims, ...debits]) addRow(r.kind, r);
      el("Account").textContent = account + " · CAD" + (repeated ? " · repeated IDs shown once" : "");
      el("AddClaim").disabled = el("AddDebit").disabled = false;
    } catch {
      el("Account").textContent = "Check the CSV below or start fresh.";
      el("Raw").open = true;
      el("AddClaim").disabled = el("AddDebit").disabled = true;
    }
  }
  function addRow(kind, row) {
    const control = document.createElement("div");
    control.className = "cv-row";
    control.dataset.kind = kind;
    control.dataset.account = row?.account || el("Rows").dataset.account || "Club";
    const debit = kind === "debit";
    const label = debit ? "Debit" : "Claim";
    control.innerHTML = `<label>${label} ID<input data-code spellcheck="false" autocapitalize="off"></label>
      <label>Date<input data-date type="date"></label>
      <label>Amount (CAD)<input data-amount inputmode="decimal"></label>
      ${debit ? '<label>Paid claim ID<input data-ref placeholder="Unknown" spellcheck="false" autocapitalize="off"></label>' : '<span aria-hidden="true"></span>'}
      <button type="button" class="cv-link">Remove</button>`;
    const input = (key) => control.querySelector("[data-" + key + "]");
    if (row) {
      input("code").value = row.id;
      input("date").value = row.date;
      input("amount").value = (row.cents / 100).toFixed(2);
      if (debit) input("ref").value = row.match;
    } else {
      const existing = Array.from(el("Rows").querySelectorAll("[data-code]"), (node) => node.value);
      let n = 1;
      const prefix = debit ? "D" : "C";
      while (existing.includes(prefix + n)) n++;
      input("code").value = prefix + n;
    }
    const remove = control.querySelector("button");
    remove.setAttribute("aria-label", "Remove " + kind + " " + input("code").value);
    remove.onclick = () => {
      control.remove();
      draftRows();
      el("AddClaim").focus({ preventScroll: true });
    };
    el("Rows").append(control);
    if (!row) {
      draftRows();
      input("code").focus();
      input("code").select();
    }
  }
  function draftRows() {
    stale();
    const rows = [header];
    for (const row of el("Rows").children) {
      const value = (key) => row.querySelector("[data-" + key + "]")?.value.trim() || "";
      const fields = [
        row.dataset.kind,
        value("code"),
        row.dataset.account,
        "CAD",
        value("date"),
        value("amount"),
        value("ref"),
      ];
      row
        .querySelector("button")
        .setAttribute("aria-label", "Remove " + row.dataset.kind + " " + value("code"));
      rows.push(fields.join(","));
    }
    el("Csv").value = rows.join("\n");
    el("Scope").value = "incomplete";
    el("FileNote").textContent = "Confirm the evidence setting after editing the rows.";
    el("AddClaim").disabled = el("AddDebit").disabled = rows.length > 80;
  }
  el("Fresh").onclick = () => {
    el("Rows").replaceChildren();
    el("Account").textContent = "Club · CAD";
    el("Rows").dataset.account = "Club";
    el("Posted").value = el("Proposed").value = "";
    el("Raw").open = false;
    addRow("claim");
    el("Posted").focus();
  };
  el("AddClaim").onclick = () => addRow("claim");
  el("AddDebit").onclick = () => addRow("debit");

  function edit() {
    el("Inputs").open = true;
    el("Posted").focus();
    el("Inputs").scrollIntoView({ block: "nearest" });
  }
  function stale() {
    token++;
    el("Save").disabled = true;
    el("Target").textContent = "this amount";
    el("Label").textContent = "Draft · Apply the records below to update the review.";
    delete el("Answer").dataset.state;
    el("Answer").replaceChildren();
    el("Review").replaceChildren();
    for (const key of ["Alert", "InputError", "FileNote", "HandoffStatus"]) el(key).textContent = "";
  }
  function show(next, source, inspect = false) {
    const current = reviewClose(next);
    stale();
    state = next;
    result = current;
    origin = source;
    for (const key of ["Posted", "Proposed", "Scope", "Csv"]) el(key).value = next[key.toLowerCase()];
    el("Raw").open = false;
    rowEditor();
    el("Inputs").open = false;
    el("Save").disabled = false;
    const { posted, proposed, debits, claims, status, repeated } = result;
    el("Target").textContent = money(proposed);
    el("Label").textContent =
      source +
      " · " +
      money(posted) +
      " posted · " +
      claims.length +
      " claim" +
      (claims.length === 1 ? "" : "s") +
      " · " +
      debits.length +
      " debit" +
      (debits.length === 1 ? "" : "s") +
      (repeated ? " · " + repeated + " repeat" + (repeated === 1 ? "" : "s") + " skipped" : "");
    el("Answer").dataset.state = status;
    el("Answer").innerHTML = `<h3>${verdict[status]}</h3><p>${
      status === "unknown"
        ? result.reason
        : result.low === result.high
          ? cashRange(result) + " remains after claims."
          : "After claims, the lowest possible balance is " +
            money(result.low) +
            " and the highest is " +
            money(result.high) +
            "."
    }</p>`;
    if (status !== "unknown") {
      el("Review").innerHTML = `<section class="cv-paper">${comparison(result)}${nextRecord(result)}</section>
        ${debits.some((d) => d.match) ? '<button class="cv-link" id="cvUndo">Withdraw all references</button>' : ""}
        ${books(result)}`;
      if (inspect) el("Books").open = true;
    }
  }
  function reference(id, value, inspect) {
    const rows = [
      ...result.claims,
      ...result.debits.map((d) => ({ ...d, match: id === null ? "" : d.id === id ? value : d.match })),
    ];
    try {
      show({ ...state, csv: serializeRows(rows) }, origin, inspect);
      if (inspect) root.querySelector('[data-match="' + id + '"]').focus({ preventScroll: true });
      else {
        el("Answer").focus({ preventScroll: true });
        el("Answer").scrollIntoView({ block: "nearest" });
      }
    } catch (error) {
      el("Save").disabled = true;
      el("Answer").dataset.state = "unknown";
      el("Answer").innerHTML =
        "<h3>Conflicting references</h3><p>Check the rejected change below. Withdraw an earlier reference before reassigning a claim.</p>";
      el("Review").querySelector(".cv-paper").hidden = true;
      el("Books").open = true;
      el("Alert").textContent =
        error.message + " Rejected the change. Choose Unverified or withdraw all references to start again.";
      const select = root.querySelector('[data-match="' + id + '"]');
      if (select) select.value = result.debits.find((d) => d.id === id).match;
      el("Alert").scrollIntoView({ block: "nearest" });
    }
  }
  el("Review").onclick = (event) => {
    const node = event.target.closest("button");
    if (!node) return;
    if (node.hasAttribute("data-inspect")) {
      el("Books").open = true;
      const key = result.question?.debit.id;
      const control = key && el("Books").querySelector('[data-match="' + key + '"]');
      (control || el("Books").querySelector("summary")).focus();
    } else if (node.id === "cvUndo") reference(null, "", false);
    else if (node.dataset.debit) reference(node.dataset.debit, node.dataset.reference, false);
  };
  el("Review").onchange = (event) => {
    if (event.target.dataset.match) reference(event.target.dataset.match, event.target.value, true);
  };
  el("Form").oninput = (event) => {
    stale();
    if (el("Rows").contains(event.target)) return draftRows();
    if (event.target === el("Csv")) {
      rowEditor();
      el("Scope").value = "incomplete";
      el("FileNote").textContent = "Review the evidence setting after editing the rows.";
    }
  };
  el("Form").onsubmit = (event) => {
    event.preventDefault();
    try {
      show(get(), "Local practice records");
      el("Answer").focus();
    } catch (error) {
      stale();
      el("InputError").textContent = error.message;
    }
  };
  el("Edit").onclick = edit;
  el("Reset").onclick = () => show(example, "Fictional example");
  el("Workshop").onclick = () => {
    show(workshop, "Fictional workshop");
    el("Answer").focus();
  };
  el("Save").onclick = () => {
    try {
      download("club-close.json", encodeClose(state), "application/json");
      el("HandoffStatus").textContent = "Handoff prepared. Open it here on the next device.";
    } catch (error) {
      el("HandoffStatus").textContent = error.message;
    }
  };
  el("Template").onclick = () => download("club-example.csv", example.csv + "\n", "text/csv");
  el("Read").onclick = () => el("Json").click();
  el("Upload").onclick = () => el("File").click();
  async function openFile(control, json) {
    const file = control.files[0];
    if (!file) return;
    control.value = "";
    const current = ++token;
    const status = el(json ? "HandoffStatus" : "FileNote");
    status.textContent = "Reading locally…";
    try {
      if (file.size > maxBytes) throw Error("Use a file up to 32 KB.");
      const text = await file.text();
      if (current !== token || !root.isConnected) return;
      if (json) {
        show(decodeClose(text), "Opened handoff");
        status.textContent = "Handoff opened. Verify the source and references independently.";
        el("Answer").focus();
      } else {
        stale();
        el("Csv").value = text;
        rowEditor();
        el("Posted").value = "";
        el("Proposed").value = "";
        el("Scope").value = "incomplete";
        status.textContent = "CSV loaded. Confirm the balance, amounts and evidence before checking.";
        el("Posted").focus();
      }
    } catch (error) {
      if (current === token) status.textContent = error.message + " Your previous records are unchanged.";
    }
  }
  el("File").onchange = () => openFile(el("File"), false);
  el("Json").onchange = () => openFile(el("Json"), true);
  show(example, origin);
}

function paper(root) {
  root.innerHTML = `<div class="cv-intro">
    <div><h2>How many shares could you end up with?</h2>
    <p>Fictional buy order · One cancellation request</p></div>
    <button id="cvAgain">Reset example</button>
    </div>
    <section class="cv-paper cv-order">
      <div class="cv-proof">
        <div id="cvExposure" tabindex="-1" aria-live="polite" aria-atomic="true"></div>
        <div class="cv-strip" role="presentation" aria-hidden="true">
          <div id="cvDone"></div><div id="cvPending"></div><div id="cvOff"></div>
        </div>
        <div id="cvBreakdown"></div>
      </div>
      <div class="cv-next">
        <h3>Order evidence</h3>
        <div class="cv-fields">
          ${field("cvSize", "Shares ordered", "100", "numeric")}
          ${field("cvBooked", "Fills on record", "40", "numeric")}
        </div>
        <label id="cvCancelLabel">Shares cancelled in the final update
          <input inputmode="numeric" id="cvCancelled" placeholder="Pending" autocomplete="off">
        </label>
        <p>Leave blank until the final update arrives. A request alone cannot stop new fills.</p>
        <div id="cvPaperActions" class="cv-choice">
          <button class="primary" id="cvFinal">Confirm 35 cancelled</button>
          <button id="cvPendingAgain">Withdraw final update</button>
          <button id="cvFill">Add missing executions</button>
        </div>
        <label class="cv-check"><input id="cvCorrection" type="checkbox">Other orders, holdings or corrections affect this position</label>
      </div>
    </section>
    <div class="cv-end"><div><h3>What the numbers mean</h3>
      <p>The range assumes whole shares, a fixed buy quantity and no earlier position. Once the final update arrives, subtract cancellations from the order size. Match the difference to actual execution records before counting any missing shares.</p></div>
      <div class="cv-choice"><a href="#reconcile/fills">Replay individual fills</a><a href="#history">Trade history</a></div>
    </div>
    <p class="cv-note">This exercise cannot predict fills, submit orders or change your paper portfolio.</p>`;
  const el = (name) => root.querySelector("#cv" + name);
  let report;
  const item = (key, label, value) =>
    `<div class="cv-pair"><span><i class="cv-swatch ${key}"></i>${label}</span><strong>${quantity(value)}</strong></div>`;
  function render() {
    const ordered = el("Size").value.trim(),
      executed = el("Booked").value.trim(),
      cancelled = el("Cancelled").value.trim();
    el("PendingAgain").hidden = cancelled === "";
    el("Final").hidden = true;
    el("Fill").hidden = true;
    try {
      if (el("Correction").checked)
        throw Error("Review the full account history. A single buy order cannot establish this position.");
      report = exposure({ ordered, executed, cancelled });
      const { size, booked, final, low, high, missing } = report;
      const left = high - booked;
      const pending = !final && left > 0;
      el("Exposure").innerHTML =
        `<h3>${pending ? "Possible position" : missing ? "Final quantity, records missing" : "Executions reconciled"}</h3>
        <b>${quantity(low)}${high !== low ? " to " + quantity(high) : ""} shares</b>
        <p>${
          pending
            ? "Up to " + quantity(left) + " more shares could fill. Wait for a final order update."
            : missing
              ? "The order implies " +
                quantity(high) +
                " shares. Only " +
                quantity(booked) +
                " have execution records. Reconcile the missing " +
                quantity(missing) +
                " before booking them."
              : "The recorded executions account for every filled share."
        }</p>`;
      el("Done").parentNode.hidden = false;
      el("Done").style.width = (100 * booked) / size + "%";
      el("Pending").style.width = (100 * left) / size + "%";
      el("Off").style.width = (100 * (size - high)) / size + "%";
      el("Breakdown").innerHTML =
        item("done", "Fills on record", booked) +
        item("pending", final ? "Missing executions" : "Still open", left) +
        item("off", "Cancelled", size - high);
      el("Final").hidden = final || size !== 100 || booked !== 40;
      el("Fill").hidden = !missing;
      el("Fill").textContent = "Add example execution of " + quantity(missing) + " shares";
    } catch (error) {
      report = null;
      el("Exposure").innerHTML = "<h3>Cannot determine exposure</h3><p></p>";
      el("Exposure").querySelector("p").textContent = error.message;
      el("Breakdown").replaceChildren();
      el("Done").parentNode.hidden = true;
    }
  }
  function update() {
    render();
    el("Exposure").focus({ preventScroll: true });
    el("Exposure").scrollIntoView({ block: "nearest" });
  }
  root.oninput = render;
  el("Again").onclick = () => {
    el("Size").value = "100";
    el("Booked").value = "40";
    el("Cancelled").value = "";
    el("Correction").checked = false;
    render();
  };
  el("Final").onclick = () => {
    el("Cancelled").value = "35";
    update();
  };
  el("PendingAgain").onclick = () => {
    el("Cancelled").value = "";
    update();
  };
  el("Fill").onclick = () => {
    if (report?.missing) {
      el("Booked").value = String(report.high);
      update();
    }
  };
  render();
}
