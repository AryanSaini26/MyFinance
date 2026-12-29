import { flowEditor, planTools, installImport, wireEntry, categoryBars, monthRows } from "./month-tools.mjs";
export { flowEditor, planTools, installImport };
// Keep live bindings for async conflict checks and reversible statement imports.
export function budget(desk) {
    const { $, put, status, kinds, localDay, monthOverview, render, forecastView, commit, ask, validMonth, csv } = desk;
    const plan = desk.state.months[desk.month],
      expenses = plan?.expenses || [];
    const iso = new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: "CAD",
    });
    const money = (cents) => iso.format(cents / 100);
    const drafts = new Set();
    const change = (type, on) => {
      if (on) drafts.add(type);
      else drafts.delete(type);
      desk.dirty = drafts.size > 0;
      if ($("sync") && desk.signed)
        put("sync", desk.dirty ? "Unsaved edits" : "Saved to account");
      $("add").querySelector("fieldset").disabled =
        !plan ||
        drafts.has("bill") ||
        drafts.has("calendar") ||
        !$("plan").hidden;
      if ($("billForm"))
        for (const field of $("billForm").querySelectorAll("input,select"))
          field.disabled =
            drafts.has("expense") ||
            drafts.has("plan") ||
            drafts.has("calendar");
    };
    const other = (type) => {
      const different = [...drafts].find((k) => k !== type);
      if (different)
        status(
          "Finish your " +
            different +
            " changes first. Your draft is still here.",
        );
      return !!different;
    };
    const limits = plan?.limits || kinds.map(() => 0);
    const today = localDay();
    const monthText = new Date(desk.month + "-01T12:00").toLocaleDateString([], {
      month: "long",
      year: "numeric",
    });
    const field = (id, label, val) =>
      '<label for="' +
      id +
      '">' +
      label +
      '</label><input type="number" min="0" step=".01" max="10000000" autocomplete="off" inputmode="decimal" placeholder="0.00" name="' +
      id +
      '" id="' +
      id +
      '" value="' +
      (val ? val / 100 : "") +
      '">';
    const amt = (id) => Math.round(($(id).valueAsNumber || 0) * 100);
    const list = Object.keys(desk.state.months).sort().reverse();
    $("panel").innerHTML =
      '<div class="line bar"><input aria-label="Budget month" id="month" name="month" type="month" value="' +
      desk.month +
      '" min="2000-01" max="2099-12"><select id="saved" name="saved" aria-label="Saved months"><option value="">Saved months (' +
      list.length +
      ")</option>" +
      list.map((m) => "<option>" + m + "</option>").join("") +
      "</select></div>" +
      (plan
        ? monthOverview(plan, desk.month, today, money)
        : '<div class="new-month"><div><b>Already have a plan?</b><p>Restore a MyFinance export.' + (desk.signed ? ' Use practice amounts only.' : ' Bank statements are reviewed separately in Activity.') + '</p></div><input hidden type="file" accept=".csv,text/csv" id="monthFile" name="monthFile" aria-label="Budget CSV"><button id="restoreMonth">Restore plan CSV</button><span id="importResult" role="status"></span></div>') +
      '<div id="flowEditor"></div><div id="planTools"></div><div class="workspace budgetgrid"><section class="sheet"><div class="line"><h2>' +
      (plan ? monthText : "Start a month") +
      '</h2><button id="edit" ' +
      (!plan ? "hidden" : "") +
      ">Edit plan</button></div>" +
      '<form id="plan" ' +
      (plan ? "hidden" : "") +
      '><p class="caption">Enter income and savings. Leave any unassigned money as a buffer.</p><div class="fields">' +
      [
        field("income", "Take-home pay", plan?.income),
        field("goal", "Savings target", plan?.goal),
        ...kinds.map((k, i) => field("cap" + i, k, limits[i])),
      ]
        .map((x) => "<div>" + x + "</div>")
        .join("") +
      '</div><div class="pair"><span>Unassigned</span><b id="buffer"></b></div><button class="primary full" data-write>Save plan</button></form>' +
      '<div id="progress" ' +
      (!plan ? "hidden" : "") +
      ">" +
      (plan ? categoryBars(plan, money) : "") +
      "</div></section>" +
      '<aside><h2>Record spending</h2><form id="add"><fieldset ' +
      (!plan ? "disabled" : "") +
      '><label for="kind">Category</label><select id="kind" name="kind">' +
      kinds.map((k) => "<option>" + k + "</option>").join("") +
      "</select>" +
      field("amount", "Amount · CAD") +
      '<label for="day">Date</label><input name="day" id="day" type="date" required value="' +
      (desk.month === today.slice(0, 7) ? today : desk.month + "-01") +
      '"><button class="primary full" data-write>Add expense</button></fieldset></form><p class="caption">' +
      (!plan ? "Save a plan before recording expenses. " : "") +
      "Your budget is independent of paper trading. Use practice amounts.</p></aside></div>" +
      '<div class="line bar"><h2>Expenses</h2><div class="line" ' +
      (!plan ? "hidden" : "") +
      '><button id="budgetCSV">Export CSV</button><button id="clearMonth" data-write>Delete month</button></div></div><div class="list">' +
      (expenses.length
        ? '<div class="ledger-head" aria-hidden="true"><span>Category</span><span>Date</span><span>Amount</span><span>Actions</span></div>' +
          [...expenses]
            .reverse()
            .sort((a, b) => b.day.localeCompare(a.day))
            .map(
              (e) =>
                '<div class="row"><b>' +
                kinds[e.kind] +
                "</b><span>" +
                e.day +
                "</span><span>" +
                money(e.amount) +
                '</span><div class="line"><button data-adjust="expense" data-entry="' +
                e.id +
                '">Edit</button><button data-write data-remove="' +
                e.id +
                '">Remove</button></div></div>',
            )
            .join("")
        : "<p>No expenses recorded for this month.</p>") +
      "</div>";
    if (plan && !desk.signed) {
      const root = document.createElement("details");
      root.className = "statement";
      const previous = desk.lastStatement?.month === desk.month ? desk.lastStatement : null;
      root.innerHTML = `<summary>Compare a bank CSV${previous ? " · Receipt and undo" : ""}</summary>
        <p>Your file stays in this tab. Reloading clears guest entries and the last receipt. Use practice amounts for ${desk.month}.</p>
        <div id="csvReceipt" hidden><p></p><div class="exports"><button id="exportReceipt">Save receipt</button><button id="undoCSV">Undo import</button></div></div>
        <input type="file" hidden id="statementFile" name="statementFile" aria-label="Bank CSV" accept=".csv,text/csv">
        <div class="exports"><button id="sampleCSV" disabled>Try sample CSV</button><button id="chooseCSV" disabled>Choose CSV</button>
          <button id="rbcCSV" disabled>RBC example</button><button id="cashCSV" disabled>Cash example</button></div>
        <p>Try the RBC file, then the overlapping Cash example. A new valid file replaces the current preview.</p>
        <details><summary>USD exchange rate and supported formats</summary>
        <p>Enter one dated exchange rate before choosing a USD file. To change it, cancel your current preview first.</p>
        <div class="cf-fields">
          <label>CAD per US$1<input id="csvRate" type="text" inputmode="decimal" placeholder="USD files only"></label>
          <label>Rate date<input id="csvRateDate" type="date"></label>
        </div>
        <p>Use the eight RBC columns (M/D/YYYY), six Wealthsimple Cash columns or Date and Amount (YYYY-MM-DD, negative spending). Debit and Credit columns also work. Review possible transfers, scheduled rent and reserved bills before posting. Credits, pending rows, known transfers and other months are excluded.</p>
        </details>
        <p role="status"></p>
        <section hidden><div class="statement-rows"></div>
          <div class="exports"><button class="primary" id="postCSV"></button><button id="cancelCSV">Cancel</button></div>
        </section>`;
      $("panel").querySelector(".balance-card").after(root);
      root.ontoggle = async () => {
        if (!root.open || !$("chooseCSV")?.disabled) return;
        try {
          const { reviewStatement, postBatch, undoBatch } = await import("./statement.mjs");
          if (!root.isConnected) return;
          root.querySelector("[role=status]").textContent = "";
          // Keep the receipt and undo path independent of the optional balance UI.
          const checkFile = (host, entries) => {
            const slot = document.createElement("div");
            host.replaceChildren(slot);
            import("./reconcile.mjs").then(module => {
              if (slot.isConnected) module.checkFile(slot, entries);
            }).catch(() => {
              slot.textContent = "Balance check unavailable. You can still review expenses.";
            });
          };
          reviewStatement(root, desk.month, plan, money, (payload) => {
            if (desk.signed || !root.isConnected || desk.locked || desk.state.months[desk.month] !== plan) return;
            if (desk.dirty) throw Error("Finish your budget edits before changing expenses.");
            if (payload) {
              [desk.state, desk.lastStatement] = postBatch(desk.state, desk.month, payload);
              const { releasedCents, impact } = desk.lastStatement.receipt;
              render((payload.rows.some(row => row.corrected)
                ? "Statement updated. Available " + money(impact.after.available) + ". "
                : releasedCents
                ? "Bill matched. C" + money(releasedCents) + " moved from reserved to spent. Available " + money(impact.after.available) + ". "
                : "Added " + payload.rows.length + " to this guest budget. ") + "Open the CSV panel to undo or save a receipt.");
            } else if (previous && previous === desk.lastStatement) {
              desk.state = undoBatch(desk.state, previous);
              desk.lastStatement = null;
              render("Import undone. Edits and other entries were kept.");
            }
          }, previous, desk.state.months, checkFile);
          for (const button of root.querySelectorAll("button[disabled]")) button.disabled = false;
        } catch {
          root.querySelector("[role=status]").textContent = "Couldn’t load the CSV reader. Close and reopen to retry.";
        }
      };
    }
    if (desk.page === "activity" && !plan) {
      $("panel").innerHTML = `<div class="activity-welcome"><section class="sheet start-activity">
        <i class="round briefcase-business"><svg class="mf-icon" aria-hidden="true"><use href="#i-wallet"/></svg></i>
        <h2>Record your first expense</h2><p>Set a monthly plan to see each expense against its category limit and remaining cash.</p>
        <a class="cta" href="#budget/${desk.month}">Set up ${monthText}</a><div id="monthChoices"></div></section>
        <section class="sheet start-activity">
        <i class="round"><svg class="mf-icon" aria-hidden="true"><use href="#i-receipt-text"/></svg></i>
        <h2>Check a statement</h2><p>Compare two local files or find the missing transfer in a sample. You can start without a budget.</p>
        <a class="check-link" href="#reconcile">Open statement check</a></section></div>`;
      for (const m of list) {
        const a = document.createElement("a");
        a.href = "#activity/" + m;
        a.textContent = "Review " + m;
        $("monthChoices").append(a);
      }
      return;
    }
    const forecast = document.createElement("div");
    forecast.id = "budgetFlow";
    const before = $("panel").querySelector(".new-month") || $("flowEditor");
    const scenario = document.createElement("div");
    if (plan) before.before(forecast,scenario);
    else {
      const grid = $("panel").querySelector(".budgetgrid");
      grid.after($("panel").querySelector(".new-month"),scenario,forecast);
    }
    if (desk.page !== "activity") {
      import("./scenario.mjs").then(({mountScenario})=>{
        if (scenario.isConnected) mountScenario(scenario,desk.month,plan,desk.state.months,!desk.signed);
      }).catch(()=>{
        scenario.textContent = "The optional comparison could not load. Your month is still available.";
      });
    }
    if (plan?.flow) forecastView(forecast, { state: desk.state, month: desk.month, compact: true });
    else {
      forecast.innerHTML =
        '<div class="pay-call"><div><b>Will rent clear before payday?</b><p>See how a one-week delay changes your lowest balance.</p></div><button id="tryLate" aria-expanded="false">Try a late paycheque</button></div><div id="lateDemo" hidden></div>';
      $("tryLate").onclick = () => {
        const box = $("lateDemo");
        box.hidden = !box.hidden;
        $("tryLate").setAttribute("aria-expanded", !box.hidden);
        $("tryLate").textContent = box.hidden
          ? "Try a late paycheque"
          : "Close example";
        if (!box.hidden)
          forecastView(box, {
            state: desk.state,
            month: desk.month,
            sample: true,
            late: true,
            compact: true,
          });
      };
    }
    if (plan)
      flowEditor($("flowEditor"), {
        month: desk.month, plan, state: desk.state, commit, ask, change, other,
      });
    planTools(desk.state, desk.month, today, { commit, ask, money, dirty: () => desk.dirty });
    if (!plan)
      installImport({
        state: desk.state,
        month: desk.month,
        today,
        money,
        commit,
        ask,
        signed: desk.signed,
        dirty: () => desk.dirty,
        active: () => !desk.locked && !desk.failed,
      });
    else
      wireEntry({
        plan,
        month: desk.month,
        today,
        money,
        commit,
        ask,
        dirty: other,
        change,
      });
    $("income").required = $("amount").required = true;
    $("income").autocomplete = "off";
    $("income").min = $("amount").min = "0.01";
    for (const key of ["month", "saved"])
      $(key).onchange = (e) => {
        if (validMonth(e.target.value))
          location.hash = desk.page + "/" + e.target.value;
      };
    $("edit").onclick = () => {
      if (desk.dirty && $("plan").hidden) {
        status("Finish or clear your draft before editing the plan.");
        return;
      }
      $("plan").hidden = !$("plan").hidden;
      $("progress").hidden = !$("plan").hidden;
      $("add").querySelector("fieldset").disabled = !$("plan").hidden;
      put("edit", $("plan").hidden ? "Edit plan" : "Cancel");
      if (!$("plan").hidden) change("plan", true);
      if ($("plan").hidden) {
        desk.dirty = false;
        render();
      }
    };
    const values = () => kinds.map((_, i) => amt("cap" + i));
    const draft = !desk.signed && !plan;
    let example = false;
    const bar = document.createElement("section");
    bar.className = "allocation";
    bar.setAttribute("aria-label", "Planned allocation");
    bar.innerHTML =
      '<div class="allocation-track" aria-hidden="true"></div><div class="allocation-key"></div><p id="balanceHint" role="status"></p>';
    if (plan) $("buffer").parentElement.before(bar);
    else {
      const preview = $("add").parentElement;
      $("add").hidden = true;
      preview.querySelector("h2").textContent = "Month preview";
      const title = document.createElement("strong");
      title.id = "allocationAmount";
      const ring = document.createElement("div");
      ring.className = "allocation-circle";
      ring.append(title);
      preview.querySelector("h2").after(ring, bar);
      preview.querySelector(".caption").textContent =
        "After you save, reserve bills here and record expenses against your limits. Practice trades use separate USD funds.";
      $("budgetCSV").closest(".bar").hidden = true;
      $("budgetCSV").closest(".bar").nextElementSibling.hidden = true;
    }
    if (draft) {
      const button = document.createElement("button");
      button.id = "tryPlan";
      button.type = "button";
      button.textContent = "Try a sample month";
      $("edit").after(button);
      button.onclick = () => {
        if (desk.dirty && !example) return;
        example = !example;
        const sample = [3500, 600, 1300, 400, 150, 160, 310, 280];
        ["income", "goal", ...kinds.map((_, i) => "cap" + i)].forEach(
          (key, i) => {
            $(key).value = example ? String(sample[i]) : "";
          },
        );
        change("plan", example);
        button.textContent = example ? "Clear sample" : "Try a sample month";
        compute();
      };
    }
    function compute() {
      const earnings = amt("income"),
        saving = amt("goal");
      const assigned = values().reduce((a, b) => a + b, 0);
      const left = earnings - saving - assigned;
      put("buffer", money(left));
      if (!plan) {
        put("allocationAmount", money(earnings - saving));
        $("allocationAmount").classList.toggle("loss", earnings < saving);
      }
      $("buffer").classList.toggle("over", left < 0);
      const parts = [
        ["Spending", assigned, "#8dbbff"],
        ["Savings", saving, "var(--accent)"],
        ["Buffer", Math.max(0, left), "#c7acf8"],
      ];
      const total = Math.max(1, earnings, saving + assigned);
      if (!plan) {
        const one = assigned / total * 100, two = (assigned+saving) / total * 100;
        $("allocationAmount").parentElement.style.background = earnings || assigned || saving
          ? `conic-gradient(#8dbbff ${one}%, var(--accent) 0 ${two}%, #c7acf8 0)`
          : "var(--line)";
      }
      bar.querySelector(".allocation-track").innerHTML = parts
        .map(
          ([, value, hue]) =>
            `<i style="width:${Math.max(0, (100 * value) / total)}%;background:${hue}"></i>`,
        )
        .join("");
      bar.querySelector(".allocation-key").innerHTML = parts
        .map(
          ([label, value, hue]) =>
            `<b style="--hue:${hue}">${label} <span>${money(value)}</span></b>`,
        )
        .join("");
      put(
        "balanceHint",
        left < 0
          ? "Over income by " +
              money(-left) +
              ". Reduce limits or the savings target."
          : earnings > 0
            ? (example ? "Sample only. " : "") +
              ((100 * saving) / earnings).toFixed(1) +
              "% of take-home pay goes to savings. " +
              (left > 0
                ? "The buffer covers unplanned expenses."
                : "Every dollar is assigned.")
            : "Enter income to preview your savings rate.",
      );
    }
    compute();
    $("plan").oninput = () => {
      example = false;
      if ($("tryPlan")) $("tryPlan").hidden = true;
      change("plan", true);
      compute();
    };

    $("plan").onsubmit = (e) => {
      e.preventDefault();
      if (other("plan")) return;
      commit(
        {
          type: "plan",
          month: desk.month,
          income: amt("income"),
          goal: amt("goal"),
          limits: values(),
        },
        "Budget saved.",
      );
    };
    $("clearMonth").onclick = () =>
      !other("delete") &&
      ask(
        "Delete " + monthText + "?",
        "Permanently remove the monthly plan and all its expenses.",
        "Delete month",
        () => commit({ type: "clear", month: desk.month }, "Month deleted."),
      );
    for (const el of document.querySelectorAll("[data-remove]"))
      el.onclick = () =>
        !other("delete") &&
        ask(
          "Remove expense?",
          "This will restore the amount to your remaining budget.",
          "Remove",
          () =>
            commit(
              { type: "remove", month: desk.month, id: el.dataset.remove },
              "Expense removed.",
            ),
        );
    $("budgetCSV").onclick = () => csv(desk.month, monthRows(desk.month, plan));
    if (desk.page === "activity") {
      const panel = $("panel"), form = $("add").parentElement;
      const rows = $("budgetCSV").closest(".bar").nextElementSibling;
      const statement = panel.querySelector(".statement");
      const dataRows = Array.from(rows.querySelectorAll(".row"));
      const filters = document.createElement("div");
      filters.className = "activity-filter";
      filters.innerHTML = '<label>Filter expenses<select id="activityKind"><option value="">All categories</option>' +
        kinds.map((k,i) => '<option value="' + i + '">' + k + '</option>').join("") +
        '</select></label><output id="activityTotal"></output>';
      const empty = document.createElement("p");
      rows.append(empty);
      const bars = document.createElement("div");
      bars.className = "activity-mix";
      bars.setAttribute("role","group");
      bars.setAttribute("aria-label","Filter recorded expenses by category");
      const totals = kinds.map((_,i)=>expenses.filter(e=>e.kind===i).reduce((sum,e)=>sum+e.amount,0));
      const sumAll = totals.reduce((sum,n)=>sum+n,0);
      if (sumAll) {
        bars.innerHTML = kinds.map((kind,i)=>totals[i] ? `<button data-category="${i}" type="button">
          <span>${kind}</span><b>${money(totals[i])}</b><i><i style="width:${totals[i]/sumAll*100}%"></i></i></button>`:"").join("");

        for(const b of bars.children) b.onclick=()=>{
          $("activityKind").value=b.getAttribute("aria-pressed")==="true" ? "" : b.dataset.category;
          showRows();
        };
      }
      let week = null;
      if (expenses.length) {
        const graph = document.createElement("div");
        rows.before(graph);
        import("./weekly.mjs").then(({weeklyView}) => {
          if (!graph.isConnected) return;
          weeklyView(graph, {
            start: desk.month + "-01",
            length:new Date(Date.UTC(+desk.month.slice(0,4), +desk.month.slice(5), 0)).getUTCDate(),
            recorded:true, entries:expenses.map(e=>({date:e.day,amount:-e.amount})),
            select(selected) { week = selected; showRows(); }
          });
        }).catch(() => { graph.textContent = "Weekly view unavailable. All expenses are still listed."; });
      }
      const showRows = () => {
        let n=0, sum=0;
        const choice = $("activityKind").value;
        for (const b of bars.children) b.setAttribute("aria-pressed",String(b.dataset.category===choice));
        [...expenses].reverse().sort((a,b)=>b.day.localeCompare(a.day)).forEach((e,i) => {
          const show = (choice === "" || Number(choice) === e.kind) &&
            (!week || (e.day >= week.start && e.day <= week.end));
          dataRows[i].hidden = !show;
          if (show) { n++; sum += e.amount; }
        });
        empty.textContent = week ? "No expenses match these filters." : "No expenses in this category.";
        empty.hidden = !expenses.length || n > 0;
        $("activityTotal").textContent = n + (n === 1 ? " expense" : " expenses") + " · C" + money(sum);
      };
      rows.before(filters,bars);
      $("activityKind").onchange = showRows;
      showRows();
      $("panel").querySelector(".balance-card").hidden = true;
      forecast.hidden = scenario.hidden = $("flowEditor").hidden = $("planTools").hidden = true;
      panel.querySelector(".budgetgrid .sheet").hidden = true;
      panel.querySelector(".budgetgrid").classList.add("entry-only");
      const editor = document.createElement("details");
      editor.innerHTML = "<summary>Record spending</summary>";
      form.before(editor);
      editor.append(form);
      form.querySelector("h2").hidden = true;
      rows.addEventListener("click",(e)=>{if(e.target.closest("[data-adjust]")) editor.open=true;},true);
      if (statement && (desk.lastStatement?.month === desk.month || location.hash.endsWith("/review"))) statement.open = true;
    }
  }
