import { billReview } from "./bill-review.mjs";
import { example, sampleMonth, project } from "./cashflow.mjs";
import { weeklyView } from "./weekly.mjs";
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
    style.href = "/myfinance/sample.css?v=59";
    document.head.append(style);
  }
  const plan = page === "budget";
  const find = selector => root.querySelector(selector);
  root.innerHTML = `<div class="sample-grid">
    <section class="sample-book">
      <div class="line"><h2>${plan ? "Plan the month" : "Projected activity"}</h2><a href="#overview">Back to forecast</a></div>
      <p class="sample-dates"></p>
      <div class="pay-preview"><span id="payStatus"></span><a href="#overview/compare" id="compareTiming">Compare paydays →</a></div>
      <div id="billLink"></div>
      ${plan ? `<form id="sampleEdit">
          <label>Weekly spending · CAD<input name="weekly" type="number" step="0.01" min="0" max="10000000" inputmode="decimal" required></label>
          <label>Payday<select name="delay"><option value="0">On time · May 14</option>${Array.from({length:14}, (_,i) => `<option value="${i+1}">${i+1} day${i?"s":""} late · May ${15+i}</option>`).join("")}</select></label>
          <button class="primary">Update forecast</button></form>
          <output id="planPreview" hidden></output><div class="line"><h3>Cash commitments</h3><button id="resetTrial">Reset sample</button></div>`
        : `<div id="weekLens"></div><div class="sample-filters seg" role="group" aria-label="Filter movements">
          <button data-flow="all" aria-pressed="true">All</button><button data-flow="in" aria-pressed="false">Income</button><button data-flow="out" aria-pressed="false">Outflows</button>
        </div><p id="filterTotal" role="status" hidden></p>`}
      <div id="sampleList"></div>
    </section>
    <aside class="sample-result" aria-label="Sample forecast">
      <div id="sampleTotals" role="status"></div>
      <a href="${plan ? "#activity/sample" : "#budget/sample"}">${plan ? "See projected activity" : "Edit sample plan"} →</a>
      <p>Fictional amounts. Two-payment history stays in this browser. Other changes reset on reload.</p>
      <a id="startPlan" class="cta" href="#budget/${month}">Start a plan</a>
    </aside></div>`;
  addVariance(find("#sampleList"));
  let filter = "all", week;
  function mountBill() {
    billReview(find("#billLink"),trial,()=>{
      week = undefined;
      find("#weekLens")?.replaceChildren();
      paint();
    });
  }
  function paint() {
    const { weekly = example.weekly, horizon = 30, delay = 0, extra = 0, extraDate, buffer = 0 } = trial;
    const r = project(sampleMonth, { ...example, weekly }, trial.months ?? {}, horizon, delay, extra, extraDate);
    const end = day(r.days.at(-1).date);
    find(".sample-dates").textContent = "May 1 – " + end + ", 2027 · " + horizon + " days";
    const status = find("#payStatus");
    const pays = r.events.filter(e => e.label === "Paycheque");
    status.classList.toggle("loss", !!r.gap);
    status.textContent = r.gap ? amount(-r.gap.balance) + " short on " + day(r.gap.date)
      : r.low.balance < buffer ? amount(buffer-r.low.balance) + " below buffer"
      : pays.length ? "First pay · " + day(pays[0].date) : "No pay in this period";
    const row = (key, value) => `<div><span>${key}</span><b>${amount(value)}</b></div>`;
    const high = Math.max(...r.days.map(d=>d.balance),100), low = Math.min(r.low.balance,0);
    const line = r.days.map((d,i) => (i ? "H" + (320*i/(horizon-1)).toFixed(1) + "V" : "M0 ") +
      (65 - 61*(d.balance-low)/(high-low)).toFixed(1)).join("");
    find("#sampleTotals").innerHTML = `<section class="forecast-strip"><span>Lowest balance · ${day(r.low.date)}</span>
      <strong class="${r.gap ? "loss" : ""}">${amount(r.low.balance)}</strong>
      <p>${r.gap ? "First shortfall on " + day(r.gap.date) : "All scheduled payments covered"}</p>
      ${buffer ? `<p>Cash buffer ${amount(buffer)} · ${r.low.balance < buffer ? amount(buffer - r.low.balance) + " short" : "covered"}</p>` : ""}
      <svg role="img" aria-label="Daily closing balances over ${horizon} days, ending at ${amount(r.balance)}" viewBox="0 0 320 76" preserveAspectRatio="none">
        <defs><linearGradient id="weekFill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
        <path d="${line} V76H0Z" fill="url(#weekFill)"/>
        <path d="${line}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
      </svg>
      <div><span>May 1</span><span>${end}</span></div></section>
      ${row("Opening cash", r.opening)}${row("Income", r.income)}${row("Outflows", -r.out)}${row(end + " close", r.balance)}`;
    if (plan) {
      const form = find("#sampleEdit");
      find("#planPreview").hidden = true;
      form.elements.weekly.value = weekly / 100;
      form.elements.delay.value = delay;
      const labels = new Map();
      for (const item of r.events) {
        const group = labels.get(item.label+"-"+item.amount) || { count: 0, unit: item.amount, date: item.date };
        group.count++;
        labels.set(item.label+"-"+item.amount, {...group,label:item.label});
      }
      find("#sampleList").innerHTML = [...labels].map(([, {count, unit, date,label}]) =>
        `<div>${movement(label, count > 1 ? count + " × " + amount(Math.abs(unit)) : day(date))}
        <b class="${unit > 0 ? "gain" : ""}">${signed(count * unit)}</b></div>`).join("");
    } else {
      const chart = find("#weekLens");
      if (!chart.hasChildNodes()) weeklyView(chart, {
        start: r.days[0].date, length:horizon, entries:r.events,
        select(selected) { week = selected; paint(); }
      });
      const visible = r.events.filter(e => (!week || (e.date >= week.start && e.date <= week.end)) &&
        (filter === "all" || (filter === "in") === (e.amount > 0)));
      const total = find("#filterTotal");
      total.hidden = filter === "all" && !week;
      const kind = filter === "all" ? "movement" : filter === "in" ? "deposit" : "outflow";
      const sum = visible.reduce((n, e) => n + e.amount, 0);
      total.textContent = !visible.length ? "No matching movements. Try another week or filter." : total.hidden ? "" :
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
    find("#sampleEdit").oninput = e => {
      const {weekly, delay} = e.currentTarget.elements;
      const preview = find("#planPreview");
      preview.hidden = !weekly.validity.valid;
      if (preview.hidden) return;
      const {low, balance} = project(sampleMonth,
        {...example,weekly:Math.round(weekly.valueAsNumber*100)}, trial.months ?? {},
        trial.horizon ?? 30,+delay.value, trial.extra ?? 0, trial.extraDate);
      const buffer = trial.buffer || 0;
      const difference = low.balance - buffer;
      preview.classList.toggle("tight", difference < 0);
      preview.textContent = "Preview · " + day(low.date) + " low " + amount(low.balance) +
        (difference < 0 ? " (" + amount(-difference) + " below " + (buffer ? "buffer" : "zero") + ")" : "") +
        " · Close " + amount(balance);
    };
    find("#sampleEdit").onsubmit = e => {
      e.preventDefault();
      const {weekly, delay} = e.currentTarget.elements;
      Object.assign(trial, {weekly: Math.round(weekly.valueAsNumber * 100), delay: +delay.value});
      delete trial.prior;
      paint();
      mountBill();
      if (matchMedia("(max-width: 800px)").matches)
        find("#sampleTotals").scrollIntoView({block:"center"});
    };
    find("#resetTrial").onclick = () => {
      for (const key of Object.keys(trial)) delete trial[key];
      paint();
      mountBill();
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
        document.getElementById("traceDay")?.click();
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
  mountBill();
}
