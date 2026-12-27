import { example, sampleMonth, project } from "./cashflow.mjs";
import { addVariance } from "./plans.mjs";

const cad = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const amount = n => (n < 0 ? "−" : "") + "C$" + cad.format(Math.abs(n) / 100);
const day = iso => new Date(iso + "T12:00").toLocaleDateString("en-CA", {month:"short", day:"numeric"});
const icons = {
  "Move-in costs": "package", Rent: "house", "Weekly spending": "shopping-basket",
  Paycheque: "briefcase-business", "Unexpected expense": "receipt-text",
};
function movement(label, detail) {
  const icon = icons[label] ?? "receipt-text";
  return `<div class="movement"><i class="round ${icon}"><svg class="mf-icon" aria-hidden="true"><use href="#i-${icon}"/></svg></i>
    <div>${label}<small>${detail}</small></div></div>`;
}
const signed = n => (n > 0 ? "+" : "") + amount(n);

// This is a forecast lens only. There is no account state or write API here.
export function sampleView(root, { page, month, trial }) {
  if (!document.getElementById("sampleStyles")) {
    const style = document.createElement("link");
    style.id = "sampleStyles";
    style.rel = "stylesheet";
    style.href = "/myfinance/sample.css?v=48";
    document.head.append(style);
  }
  const plan = page === "budget";
  const find = selector => root.querySelector(selector);
  root.innerHTML = `<div class="sample-grid">
    <section class="sample-book">
      <div class="line"><h2>${plan ? "Plan the month" : "Projected activity"}</h2><a href="#overview">Back to forecast</a></div>
      <p class="sample-dates"></p>
      ${plan ? `<form id="sampleEdit">
          <label>Weekly spending · CAD<input name="weekly" type="number" step="0.01" min="0" max="10000000" inputmode="decimal" required></label>
          <label>Payday<select name="delay"><option value="0">On time · May 14</option><option value="7">7 days late · May 21</option></select></label>
          <button class="primary">Update forecast</button></form>
          <div class="line"><h3>Cash commitments</h3><button id="resetTrial">Reset sample</button></div>`
        : `<div class="sample-filters seg" role="group" aria-label="Filter movements">
          <button data-flow="all" aria-pressed="true">All</button><button data-flow="in" aria-pressed="false">Income</button><button data-flow="out" aria-pressed="false">Outflows</button>
        </div><p id="filterTotal" role="status" hidden></p>`}
      <div id="sampleList"></div>
    </section>
    <aside class="sample-result" aria-label="Sample forecast">
      <div id="sampleTotals" role="status"></div>
      <a href="${plan ? "#activity/sample" : "#budget/sample"}">${plan ? "See projected activity" : "Edit sample plan"} →</a>
      <p>Fictional amounts. Changes stay in this tab until you reload or sign in.</p>
      <a id="startPlan" class="cta" href="#budget/${month}">Start a plan</a>
    </aside></div>`;
  addVariance(find(".sample-dates"));
  let filter = "all";
  function paint() {
    const { weekly = example.weekly, horizon = 30, delay = 0, extra = 0, extraDate, buffer = 0 } = trial;
    const r = project(sampleMonth, { ...example, weekly }, {}, horizon, delay, extra, extraDate);
    const end = day(r.days.at(-1).date);
    find(".sample-dates").textContent = "May 1 – " + end + ", 2027 · " + horizon + " days";
    const row = (key, value) => `<div><span>${key}</span><b>${amount(value)}</b></div>`;
    find("#sampleTotals").innerHTML = `<span>Lowest balance · ${day(r.low.date)}</span>
      <strong class="${r.gap ? "loss" : ""}">${amount(r.low.balance)}</strong>
      <p>${r.gap ? "First shortfall on " + day(r.gap.date) : "All scheduled payments covered"}</p>
      ${buffer ? `<p>Cash buffer ${amount(buffer)} · ${r.low.balance < buffer ? amount(buffer - r.low.balance) + " short" : "covered"}</p>` : ""}
      ${row("Opening cash", r.opening)}${row("Income", r.income)}${row("Outflows", -r.out)}${row(end + " close", r.balance)}`;
    if (plan) {
      const form = find("#sampleEdit");
      form.elements.weekly.value = weekly / 100;
      form.elements.delay.value = delay;
      const labels = new Map();
      for (const item of r.events) {
        const group = labels.get(item.label) || { count: 0, unit: item.amount, date: item.date };
        group.count++;
        labels.set(item.label, group);
      }
      find("#sampleList").innerHTML = [...labels].map(([label, {count, unit, date}]) =>
        `<div>${movement(label, count > 1 ? count + " × " + amount(Math.abs(unit)) : day(date))}
        <b class="${unit > 0 ? "gain" : ""}">${signed(count * unit)}</b></div>`).join("");
    } else {
      const visible = r.events.filter(e => filter === "all" || (filter === "in") === (e.amount > 0));
      const total = find("#filterTotal");
      total.hidden = filter === "all";
      const kind = filter === "in" ? "deposit" : "outflow";
      const sum = visible.reduce((n, e) => n + e.amount, 0);
      total.textContent = total.hidden ? "" :
        `${visible.length} ${kind}${visible.length === 1 ? "" : "s"} · ${signed(sum)}. Balances include all movements.`;
      find("#sampleList").innerHTML = `<div class="sample-head"><span>Movement</span><span>Amount</span><span>Balance</span></div>` +
        visible.map(e => {
          const low = e === r.low;
          const date = day(e.date);
          const link = `<a href="#overview" data-day="${r.days.findIndex(d => d.date === e.date)}"
            aria-label="${date}${low ? " · Low" : ""} · ${e.label}, inspect on forecast" title="Inspect ${date} on forecast">${date}${low ? ' · Low <svg class="mf-icon" aria-hidden="true"><use href="#i-chart-line"/></svg>' : ""}</a>`;
          return `<div${low ? " data-low" : ""}>${movement(e.label, link)}
            <b class="${e.amount > 0 ? "gain" : ""}">${signed(e.amount)}</b>
            <b class="${e.balance < 0 ? "loss" : ""}"><span>Bal. </span>${amount(e.balance)}</b></div>`;
        }).join("");
    }
  }
  if (plan) {
    find("#sampleEdit").onsubmit = e => {
      e.preventDefault();
      const {weekly, delay} = e.currentTarget.elements;
      Object.assign(trial, {weekly: Math.round(weekly.valueAsNumber * 100), delay: +delay.value});
      delete trial.prior;
      paint();
      if (matchMedia("(max-width: 800px)").matches)
        find("#sampleTotals").scrollIntoView({block:"center"});
    };
    find("#resetTrial").onclick = () => {
      for (const key of Object.keys(trial)) delete trial[key];
      paint();
    };
  } else {
    // Let the existing hash router mount the forecast before selecting a day.
    find("#sampleList").onclick = e => {
      const link = e.target.closest("a[data-day]");
      if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
      window.addEventListener("hashchange", () => {
        const slider = document.getElementById("inspectDay");
        if (location.hash !== "#overview" || !slider) return;
        slider.value = link.dataset.day;
        slider.dispatchEvent(new Event("input"));
        slider.focus({preventScroll: true});
        slider.scrollIntoView({block: "center"});
      }, {once: true});
    };
    for (const button of root.querySelectorAll("[data-flow]")) {
      button.onclick = () => {
        filter = button.dataset.flow;
        for (const b of root.querySelectorAll("[data-flow]")) b.setAttribute("aria-pressed", b === button);
        paint();
      };
    }
  }
  paint();
}
