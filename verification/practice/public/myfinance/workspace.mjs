import { kinds } from "./ledger.mjs";
import { pace } from "./plans.mjs";
import { breakdown, parseMonth } from "./review.mjs";
const $ = (id) => document.getElementById(id);
const total = (items) => items.reduce((n, r) => n + r.amount, 0);
const pct = (n, d) => ((100 * n) / Math.max(d, 1)).toFixed(2) + "%";
const caption = (label, value) =>
  `<div><span>${label}</span><strong>${value}</strong></div>`;

export function monthOverview(plan, month, today, money) {
  const { available, due, left, perDay, spent, scheduled, savings } = pace(
    plan,
    month,
    today,
  );
  const totalPlan = Math.max(plan.income, spent + due + savings);
  const dayText = left
    ? `Plan average · ${money(perDay)} per day for ${left} ${left === 1 ? "day" : "days"}`
    : "Final balance after planned savings";
  const soon = (plan.bills || []).filter((b) => b.day < today);
  const next = (plan.bills || []).map((b) => b.day).sort()[0];
  const dueSummary = soon.length
    ? `${soon.length} overdue · ${money(total(soon))} reserved`
    : next
      ? "Next bill · " +
        new Date(next + "T12:00:00").toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })
      : scheduled
        ? money(scheduled) + " scheduled costs included"
        : "No unpaid bills this month";
  return `<section class="balance-card" aria-label="Monthly plan summary">
    <div class="balance-title"><div>
    <span>${available < 0 ? "Plan shortfall" : "Left after bills &amp; savings"}</span>
    <strong id="available" class="${available < 0 ? "loss" : ""}">${money(Math.abs(available))}</strong>
    <p>${available < 0 ? "Review upcoming bills or lower the savings target." : dayText}</p>
    </div><div class="month-parts">
      ${caption("Take-home pay", money(plan.income))}
      ${caption("Spent", money(spent))}
      ${caption("Reserved", money(due))}
      ${caption(savings > plan.goal ? "Savings transfer" : "Savings target", money(savings))}
    </div></div>
    <div class="parts-line" aria-hidden="true"><i style="width:${pct(spent, totalPlan)}"></i><i style="width:${pct(due, totalPlan)}"></i><i style="width:${pct(savings, totalPlan)}"></i></div>
    ${plan.flow ? `<p>Monthly plan only. ${money(scheduled)} of calendar costs are included in reserves. The forecast below uses the actual dates you entered.</p>` : ""}
    <div class="balance-foot"><span>${dueSummary}</span><span>CAD · monthly plan</span></div>
  </section>`;
}

export function categoryBars(plan, money) {
  return breakdown(plan)
    .map(({ limit, spent, reserved, left }, i) => {
      const size = Math.max(limit, spent + reserved);
      return `<div class="category">
      <div class="category-line"><b>${kinds[i]}</b><span class="${left < 0 ? "loss" : ""}">${money(Math.abs(left))} ${left < 0 ? "over" : "left"}</span></div>
      <div class="parts-line" aria-hidden="true"><i style="width:${pct(spent, size)}"></i><i style="width:${pct(reserved, size)}"></i></div>
      <p>${money(spent)} spent${reserved ? " + " + money(reserved) + " reserved" : ""} · ${money(limit)} limit</p>
    </div>`;
    })
    .join("");
}

export function installImport({
  state,
  month,
  today,
  money,
  ask,
  commit,
  signed,
  dirty,
  active,
}) {
  const file = $("monthFile"),
    result = $("importResult");
  $("restoreMonth").onclick = () => file.click();
  file.onchange = async () => {
    const source = file.files?.[0];
    if (!source) return;
    file.value = "";
    try {
      if (source.size > 32768)
        throw Error("Choose a MyFinance monthly export under 32 KB.");
      const { data, preview } = parseMonth(await source.text());
      if (!active() || !file.isConnected || $("modal").open) return;
      if (data.month !== month)
        throw Error(
          "Choose " +
            data.month +
            " in the month picker before importing this file.",
        );
      if (state.months[month])
        throw Error("This month already has a plan. Nothing was replaced.");
      const glance = pace(preview, month, today);
      const summary = `${month} · ${money(preview.income)} income, ${preview.expenses.length} expenses (${money(glance.spent)}), ${preview.bills.length} unpaid bills (${money(glance.due)}). ${signed ? "Save these values to your account?" : "Import into this guest tab until reload?"}${dirty() ? " This replaces the unfinished form." : ""}`;
      result.textContent = "";
      ask("Restore this month?", summary, "Restore month", () => {
        if (active() && file.isConnected) commit(data, "Month restored.");
      });
    } catch (e) {
      result.textContent =
        e.message || "Couldn’t read this file. Try a fresh MyFinance export.";
    }
  };
}

export function wireEntry({
  plan,
  month,
  today,
  money,
  commit,
  dirty,
  change,
  ask,
}) {
  const from = month + "-01";
  const days = new Date(
    Date.UTC(+month.slice(0, 4), +month.slice(5), 0),
  ).getUTCDate();
  const rows = { expense: plan.expenses, bill: plan.bills || [] };
  const original = pace(plan, month, today);
  const categories = breakdown(plan);
  for (const type of ["expense", "bill"]) {
    const bill = type === "bill";
    const form = $(bill ? "billForm" : "add"),
      amount = $(bill ? "billAmount" : "amount"),
      date = $(bill ? "due" : "day"),
      kind = $(bill ? "billKind" : "kind");
    const submit = form.querySelector("button"),
      defaultText = submit.textContent;
    let editing = null;
    date.min = from;
    date.max = month + "-" + days;
    const effect = document.createElement("p");
    effect.className = "preview-copy";
    effect.role = "status";
    effect.id = type + "Preview";
    form.append(effect);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.hidden = true;
    cancel.textContent = "Cancel edit";
    form.append(cancel);
    const update = () => {
      const cents = Math.round(amount.valueAsNumber * 100);
      if (!amount.validity.valid || !Number.isSafeInteger(cents) || cents < 1) {
        effect.textContent = "";
        return;
      }
      const left = original.available + (editing?.amount || 0) - cents;
      const i = kind.selectedIndex;
      const room =
        categories[i].left + (editing?.kind === i ? editing.amount : 0) - cents;
      effect.classList.toggle("loss", left < 0 || room < 0);
      effect.textContent = `After this ${bill ? "bill" : "expense"} · ${money(Math.abs(left))} ${left < 0 ? "short" : "left"}${original.left && left >= 0 ? " (" + money(Math.floor(left / original.left)) + "/day)" : ""}. ${kinds[i]} ${money(Math.abs(room))} ${room < 0 ? "over" : "left"}.`;
    };
    let modified = false;
    form.oninput = () => {
      modified = !!editing || !!amount.value;
      cancel.hidden = !modified;
      cancel.textContent = editing ? "Cancel edit" : "Clear draft";
      change(type, modified);
      update();
    };
    const reset = () => {
      editing = null;
      form.reset();
      delete form.dataset.request;
      kind.selectedIndex = 0;
      cancel.hidden = true;
      submit.textContent = defaultText;
      modified = false;
      change(type, false);
      update();
    };
    cancel.onclick = reset;
    for (const b of document.querySelectorAll("[data-adjust='" + type + "']")) {
      b.onclick = () => {
        const row = rows[type].find((r) => r.id === b.dataset.entry);
        if (!row) return;
        const open = () => {
          if (!$("plan").hidden) {
            $("plan").hidden = true;
            $("progress").hidden = false;
            $("add").querySelector("fieldset").disabled = false;
            $("edit").textContent = "Edit plan";
          }
          if (bill) $("dueList").open = true;
          editing = row;
          delete form.dataset.request;
          amount.value = (row.amount / 100).toFixed(2);
          date.value = row.day;
          kind.selectedIndex = row.kind;
          cancel.hidden = false;
          submit.textContent = "Update " + type;
          modified = true;
          change(type, true);
          update();
          amount.focus();
          form.scrollIntoView({ block: "center" });
        };
        if (dirty(type)) return;
        if (modified)
          ask(
            "Replace this draft?",
            "The saved entry stays unchanged until you update it.",
            "Edit entry",
            open,
          );
        else open();
      };
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      if (dirty(type)) return;
      const entry = {
        month,
        day: date.value,
        amount: Math.round(amount.valueAsNumber * 100),
        kind: kind.selectedIndex,
      };
      const action = editing
        ? { ...entry, type: "amend", target: type, id: editing.id }
        : {
            ...entry,
            type,
            id: (form.dataset.request ||= crypto.randomUUID()),
          };
      commit(
        action,
        editing
          ? "Entry updated."
          : bill
            ? "Bill reserved."
            : "Expense recorded.",
      );
    };
  }
}

export function resultsPanel(summary, money) {
  const { pnl, fees, fills, sells, wins, series } = summary;
  const min = Math.min(...series),
    max = Math.max(...series);
  const x = (i) => 8 + (354 * i) / Math.max(1, series.length - 1);
  const y = (v) => (max === min ? 39 : 8 + (62 * (max - v)) / (max - min));
  const path = series
    .map((v, i) => [x(i).toFixed(2), y(v).toFixed(2)].join(","))
    .join(" ");
  const chart = sells
    ? `<svg viewBox="0 0 370 78" role="img" aria-label="Cumulative realized profit by sale, from zero to ${money(pnl)}, low ${money(min)}, high ${money(max)}">
    <path d="M8 ${y(0)} H362" stroke="currentColor" stroke-dasharray="3 5" opacity=".38"/>
    <polyline points="${path}" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linejoin="round"/>
    <circle cx="362" cy="${y(pnl)}" r="4" fill="currentColor"/></svg>`
    : "";
  return `<section class="performance" aria-label="Filtered trading results">
    <div class="result-hero"><div><span>Realized P&amp;L · USD</span><strong class="${pnl < 0 ? "loss" : ""}">${money(pnl)}</strong>
    <p>${sells ? "Cumulative by sale, after fees" : "Sell a position to see realized results."}</p></div><div class="curve ${pnl < 0 ? "loss" : ""}">${chart}</div></div>
    <div class="month-parts">${caption("Fills", fills.length)}${caption("Fees on fills", money(fees))}${caption("Sales", sells)}${caption("Profitable sales", sells ? wins + " of " + sells : "—")}</div>
    </section>`;
}
