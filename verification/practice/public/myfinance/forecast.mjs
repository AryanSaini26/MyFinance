import { count } from "./signals.mjs";
import {
  project,
  nextPayday,
  weeklyLimit,
  example,
  sampleMonth,
  dateAt,
} from "./cashflow.mjs";
const cash = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const cents = (n) => cash.format(n / 100);
const short = (n) => (n < 0 ? "−" : "") + "C" + cents(Math.abs(n));
const day = (iso) =>
  new Date(iso + "T12:00").toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
  });
const glyph = name => `<svg class="mf-icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const categories = {
  "Opening cash":"wallet", "Paycheque":"briefcase-business", "Move-in costs":"package",
  "Rent":"house", "Weekly spending":"shopping-basket", "Savings transfer":"piggy-bank"
};
// Group only money that actually leaves cash, including applied transfers.
// Labels are fixed by project(), never transaction descriptions.
function allocation({events, out}) {
  const sums = new Map();
  for (const {amount, label} of events)
    if (amount < 0) sums.set(label, (sums.get(label) || 0) - amount);
  const groups = [...sums].sort((a, b) => b[1] - a[1]);
  const colors = ["--accent","--compare","--green","--mf-warn","--mf-loss"];
  const color = i => `var(${colors[i] || "--muted"})`;
  return `<details id="allocation"><summary>Outflow breakdown
    <i aria-hidden="true">${groups.map(([, amount], i) =>
      `<i style="flex:${amount / out};background:${color(i)}"></i>`).join("")}</i></summary>
    ${groups.map(([label, amount], i) =>
      `<div><i style="background:${color(i)}"></i>${label}<span>${+(100 * amount / out).toFixed(1)}%</span><b>${short(amount)}</b></div>`).join("")}
    </details>`;
}
function cashPlot(r, baseline, buffer) {
  const width = 740,
    pad = 12,
    high = 189,
    values = [...r.events, ...baseline.events].map((e) => e.balance);
  const min = Math.min(0, ...values, r.low.balance, baseline.low.balance),
    top = Math.max(100, ...values, r.days[0].balance, baseline.days[0].balance, min + 1);
  // Keep an honest stepped series and scale labels. Values here are cents.
  const rough = (top-min)/4;
  const base = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1,1.5,2,2.5,4,5,10].find(k=>k*base >= rough)*base;
  const floor = Math.floor(min/step)*step;
  const max = Math.ceil(top/step)*step;
  const ticks = Array.from({length:1+Math.round((max-floor)/step)},(_,i)=>floor+i*step);
  const x = (iso) =>
    pad +
    ((width - 2 * pad) * (Date.parse(iso) - Date.parse(r.days[0].date))) /
      86400000 /
      (r.days.length - 1);
  const y = (n) => high - ((n - floor) / (max - floor)) * (high - 16);
  const path = (items) =>
    "M" +
    items
      .map((e) => x(e.date).toFixed(1) + " " + y(e.balance).toFixed(1))
      .join(" H")
      .replace(/H([\d.]+) /g, "H$1 V");
  const line = path(r.days),
    lx = x(r.low.date),
    ly = y(r.low.balance);
  const marks = [0, 0.25, 0.5, 0.75, 1].map((k) =>
    r.days[Math.round((r.days.length - 1) * k)].date,
  );
  const axis = new Intl.NumberFormat("en-CA",{notation:"compact",maximumFractionDigits:2});
  const html = `<div class="scale" aria-hidden="true">${ticks.map(v=>`<span style="top:${100*y(v)/206}%">${v<0?"−":""}$${axis.format(Math.abs(v)/100)}</span>`).join("")}</div>
    <svg aria-hidden="true" viewBox="0 0 740 206" class="flow-graph" preserveAspectRatio="none">
    <defs><linearGradient id="tone" x1="0" x2="0" y1="0" y2="1"><stop stop-color="currentColor" stop-opacity=".19"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    ${ticks.filter(n=>n!==0).map((n) => `<path d="M12 ${y(n)}H728" stroke="var(--chart-grid)" stroke-dasharray="3 5"/>`).join("")}
    ${r.days.map((d,i) => d.minimum < buffer ? `<rect x="${x(d.date)-358/(r.days.length-1)}" width="${716/(r.days.length-1)}" y="10" height="183" fill="var(--loss)" opacity=".09"/>` : "").join("")}
    <path d="M12 ${y(0)}H728" stroke="var(--chart-zero)" stroke-dasharray="5 6"/>
    <path d="${line}V203H12Z" fill="url(#tone)"/>
    ${buffer && buffer <= max ? `<path class="buffer-line" d="M12 ${y(buffer)}H728" stroke="var(--mf-warn)" stroke-width="1.5" stroke-dasharray="2 3"/>` : ""}
    ${baseline !== r ? `<path d="${path(baseline.days)}" stroke="var(--mf-tertiary)" stroke-width="2" opacity=".8" stroke-dasharray="5 6" fill="none"/>` : ""}
    <path d="${line}" stroke="currentColor" stroke-linejoin="round" vector-effect="non-scaling-stroke" stroke-width="2.4" fill="none"/>

    <path id="lowMarker" d="M${lx} ${ly}V${y(r.days.find(d => d.date === r.low.date).balance)}" stroke="currentColor" stroke-width="2" stroke-dasharray="3 4"/>
    <path id="cashCursor" stroke="var(--mf-tertiary)" stroke-dasharray="2 5"/></svg>
    ${r.events.filter(e=>e.label==="Paycheque").map(e=>`<i class="pay-point" aria-hidden="true" style="left:${100*x(e.date)/width}%;top:calc(var(--plot)*${y(e.balance)/206})"></i>`).join("")}
    <i class="low-point" aria-hidden="true" style="left:${100*lx/width}%;top:calc(var(--plot)*${ly/206})"></i>
    <span class="point-tag" aria-hidden="true"></span>
    <i class="inspect-dot" aria-hidden="true"></i>
    <div class="flow-tip" id="cashTip" hidden></div>
    <div class="flow-axis">${marks.map(m => `<span style="left:${100*x(m)/width}%">${day(m)}</span>`).join("")}</div>`;
  return {html, heights: r.days.map(p => y(p.balance)/206)};
}

const fmtHero = (n) => {
  const s = short(n);
  return s.replace(/^([−-]?C?\$)([^.]+)(\.\d+)?$/, '<span class="money-dim">$1</span>$2<span class="money-dim">$3</span>');
};

export function forecastView(
  root,
  { state, month, sample = false, trial, late = false, compact = false },
) {
  const m = sample ? sampleMonth : month,
    schedule = sample ? { ...example, weekly: trial?.weekly ?? example.weekly } : state.months[m].flow;
  const plans = sample ? trial?.months ?? {} : state.months;
  const start = m + "-01";
  if (sample) count("sample");
  let delay = trial?.delay ?? (late ? 7 : 0),
    horizon = trial?.horizon ?? 30,
    cost = trial?.outside ?? trial?.extra ?? 0,
    extraDate = trial?.extraDate ?? start;
  const read = (id) => root.querySelector("#" + id);
  root.innerHTML = `${compact ? "" : '<div class="flow-over"><section class="vista" id="vista" aria-label="Balance outlook"></section><section id="cf-summary" aria-label="Forecast summary"></section></div>'}
  <section class="flow-wrap" aria-label="Cash flow forecast">
    <div class="flow-main">
      <div class="flow-top">
      <h2 class="forecast-mode">
        <button type="button" aria-label="Forecast chart" id="showChart" aria-pressed="true" aria-controls="cashPlot">${glyph("chart-line")}<span>Forecast</span><span class="short-tab">Chart</span></button>
        <button type="button" aria-label="Calendar dates" id="showCalendar" aria-pressed="false" aria-controls="calendarView" title="Find a date for a purchase">${glyph("calendar-days")}<span>Calendar</span><span class="short-tab">Dates</span></button>
        ${schedule.pay && !compact ? `<button type="button" id="showPaydays" aria-pressed="false" aria-controls="payView" title="Compare payday delays">${glyph("arrow-left-right")}<span>Compare</span></button>` : ""}
      </h2>
      <div class="seg" aria-label="Forecast length" role="group">${[30, 60, 90].map((n) => `<button data-span="${n}" aria-label="${n} days">${n}D</button>`).join("")}</div></div>
      ${trial ? '<div id="repair" hidden><span></span><button type="button" id="tryLimit"></button></div>' : ""}
      <div id="cashReadout" aria-live="polite">
        <strong></strong><div><b>Lowest balance</b><p id="lowEvent"></p>
          ${trial ? '<button type="button" id="cashBuffer" aria-controls="bufferForm" aria-expanded="false">Cash buffer</button>' : ""}
        </div>
      </div>
      ${trial ? `<form id="bufferForm" hidden>
        <label>Minimum balance · CAD<input type="number" name="buffer" min="0.01" max="10000000" step=".01" inputmode="decimal" required></label>
        <button>Apply</button><button type="button" id="clearBuffer">Clear</button></form>` : ""}
      <div id="cashPlot"></div>
      <div class="day-inspect"><input type="range" id="inspectDay" name="inspectDay" aria-label="Inspect daily closing cash" min="0" step="1"><output id="dailyValue" for="inspectDay"></output>
        <button type="button" id="traceDay" aria-expanded="false" aria-controls="dayPanel">Details</button></div>
      <section id="dayPanel" aria-label="Daily cash movement" hidden></section>
      <div class="what-if"><span class="test-pay" ${schedule.pay ? "" : "hidden"}>Payday</span><div class="seg" role="group" aria-label="Payday timing" ${schedule.pay ? "" : "hidden"}><button id="onTime"><span class="pay-prefix">Pay on time</span><span class="pay-normal">On time</span></button><button id="latePay">7 days late</button></div>
      <button id="extraCost" aria-expanded="false">${glyph("plus")}Extra cost</button></div>
      ${schedule.transfer ? '<label>Savings transfers<select id="fundingMode"><option value="planned">As scheduled</option><option value="skip">Skip if short</option></select></label>' : ""}
      <form id="costForm" hidden><label>Extra cost · CAD<input type="number" min="0.01" max="10000000" required step=".01" inputmode="decimal" name="surprise" value="250"></label>
      <label>Expense date<input type="date" name="when" required min="${start}" value="${start}"></label><button>Compare</button><button type="button" id="undoExtra">Clear cost</button><button id="moveCost" type="button" hidden></button></form>
      <p class="flow-note" id="pendingCost" role="status" hidden></p>
      <p class="flow-note" id="delta"></p>
      <section id="payView" aria-label="Compare payday delays" hidden></section>
      <div id="calendarView" hidden></div>
    </div>
    <div class="flow-side"><div class="line"><h2 id="timelineTitle">Cash movements</h2>${trial ? '<a href="#activity/sample">View all</a>' : '<span class="currency">CAD</span>'}</div><div id="timeline"></div>
    ${trial ? `<a class="link-bill" href="#activity/bills">${trial.bill==="history" ? "C$"+trial.remaining/100+" due · Two payments" : trial.bill === "linked" ? "Bill settled · View receipt" : trial.bill === "partial" ? "C$30 due · View receipt" : trial.bill ? "C$80 due · Review bill" : "Compare a recurring bill"} →</a>` : ""}
    <p class="flow-note" id="untilPay" aria-live="polite"></p>
    <details id="cf-more"><summary aria-describedby="untilPay">Full calendar</summary><div id="allDays" tabindex="0" role="region" aria-label="Daily forecast"></div></details>
    </div></section>
    ${compact ? '<div class="cf-summary" id="cf-summary"></div>' : ""}
    <div class="flow-foot"><span>${sample ? "Fictional plan." : "Recorded items from other months are included."} Payments precede same-day deposits. Scenario changes are temporary.</span>
    ${compact ? "" : `<a href="#budget/${month}${sample ? "" : "/schedule"}">${sample ? "Create a plan" : "Edit cash calendar"}</a>`}</div>`;
  if (trial) {
    const header = root.querySelector(".flow-over");
    if (trial.slim === undefined && matchMedia("(max-width:685px) and (max-height:760px)").matches) trial.slim = true;
    if (location.hash==="#overview/compact") trial.slim = true;
    if (location.hash==="#overview/full") trial.slim = false;
    const shrink = document.createElement("button");
    shrink.id = "compactView";
    const display = () => {
      header.classList.toggle("slim", !!trial.slim);
      shrink.setAttribute("aria-label",trial.slim ? "Expand summary" : "Compact summary");
      shrink.title = shrink.getAttribute("aria-label");
      shrink.setAttribute("aria-expanded", !trial.slim);
      shrink.innerHTML = '<svg class="mf-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>';
    };
    shrink.onclick = () => { trial.slim = !trial.slim; display(); };
    header.append(shrink);
    display();
    const form = read("bufferForm"), toggle = read("cashBuffer");
    const closeBuffer = () => {
      form.hidden = true;
      toggle.setAttribute("aria-expanded", false);
      toggle.focus();
    };
    toggle.onclick = () => {
      if (!form.hidden) return closeBuffer();
      form.hidden = false;
      toggle.setAttribute("aria-expanded", true);
      read("clearBuffer").textContent = trial.buffer ? "Clear" : "Cancel";
      form.elements.buffer.value = trial.buffer ? trial.buffer / 100 : 100;
      form.elements.buffer.focus();
      form.elements.buffer.select();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      trial.buffer = Math.round(form.elements.buffer.valueAsNumber * 100);
      closeBuffer();
      render();
    };
    form.onkeydown = e => {
      if (e.key === "Escape") closeBuffer();
    };
    read("clearBuffer").onclick = () => {
      delete trial.buffer;
      closeBuffer();
      render();
    };
    read("repair").before(root.querySelector(".what-if"), read("costForm"));
    read("costForm").elements.when.value = extraDate;
    if (cost) {
      read("costForm").elements.surprise.value = cost / 100;
      read("costForm").hidden = false;
      read("extraCost").setAttribute("aria-expanded", true);
    }
  }
  const main = root.querySelector(".flow-main");
  const calendarRoot = read("calendarView");
  const form = read("costForm");
  const trace = read("traceDay"), panel = read("dayPanel");
  const payRoot = read("payView"), payToggle = read("showPaydays");
  let turn = 0, revision = 0, forecastVersion = 0, chosen = delay || 7;
  function setCalendar(open, studying = false) {
    ++turn;
    main.toggleAttribute("data-calendar", open);
    main.toggleAttribute("data-paydays", studying);
    read("timelineTitle").textContent = studying ? "Current forecast" : "Cash movements";
    payRoot.hidden = !studying;
    if (!studying) payRoot.replaceChildren();
    payToggle?.setAttribute("aria-pressed", String(studying));
    read("showCalendar").setAttribute("aria-pressed", String(open));
    read("showChart").setAttribute("aria-pressed", String(!open && !studying));
    calendarRoot.hidden = !open;
    if (!open) calendarRoot.replaceChildren();
  }
  read("showChart").onclick = () => setCalendar(false);
  function render(keepDay = false) {
    // A shorter window excludes the purchase without deleting it. Other
    // views only consume active expenses and cannot post a future one early.
    const extra = extraDate <= dateAt(start, horizon - 1) ? cost : 0;
    const pending = read("pendingCost");
    pending.hidden = !cost || !!extra;
    pending.textContent = pending.hidden ? "" :
      short(cost) + " on " + day(extraDate) + " is outside this forecast. Extend the range to include it again.";
    const original = project(m, trial ? example : schedule, plans, horizon);
    const skipIfShort = read("fundingMode")?.value === "skip";
    const compare = delay || extra || skipIfShort || (trial && schedule.weekly !== example.weekly);
    const r = compare
      ? project(m, schedule, plans, horizon, delay, extra, extraDate, { skipIfShort })
      : original;
    const low = r.low, buffer = trial?.buffer ?? 0;
    if (trial) {
      Object.assign(trial, {delay, horizon, extra, outside: cost - extra || undefined, extraDate, weekly: schedule.weekly});
      read("cashBuffer").textContent = "Cash buffer" + (buffer ? " " + short(buffer) : "");
      const box = read("repair"), apply = read("tryLimit");
      const limit = weeklyLimit(r, schedule.weekly, buffer);
      const undo = trial.prior != null;
      box.hidden = low.balance >= buffer && !undo;
      apply.hidden = limit === null && !undo;
      if (limit === null) {
        const best = project(m, {...schedule, weekly: 0}, plans, horizon, delay, extra, extraDate).low;
        box.firstChild.textContent = `Even zero weekly spending leaves you ${short(buffer - best.balance)} below ${buffer ? "the buffer" : "zero"} on ${day(best.date)}.`;
      } else if (undo) {
        box.firstChild.textContent = low.balance < buffer
          ? `Undo to try ${short(limit)}/week.`
          : `Testing ${short(schedule.weekly)}/week instead of ${short(trial.prior)}.`;
      } else {
        box.firstChild.textContent = `Cut ${short(schedule.weekly - limit)} per week to keep all ${horizon} days at or above ${buffer ? short(buffer) : "zero"}.`;
      }
      apply.textContent = undo ? "Undo change" : limit === null ? "" : `Try ${short(limit)}/week`;
      apply.onclick = () => {
        if (undo) {
          schedule.weekly = trial.prior;
          delete trial.prior;
        } else if (limit !== null) {
          trial.prior = schedule.weekly;
          schedule.weekly = limit;
        }
        render();
        if (box.hidden || apply.hidden) read("latePay").focus();
      };
    }
    // The purchase replaces, rather than accumulates with, the last trial.
    // Re-evaluate on every horizon change and ignore obsolete module loads.
    const applyCost = function(cents, date) {
      setCalendar(false);
      cost = cents;
      extraDate = date;
      form.elements.when.value = date;
      form.elements.surprise.value = cents / 100;
      form.hidden = false;
      read("extraCost").setAttribute("aria-expanded","true");
      render();
      const slider = read("inspectDay");
      slider.value = r.days.findIndex(d => d.date === date);
      slider.dispatchEvent(new Event("input"));
      slider.focus({preventScroll:true});
      slider.scrollIntoView({block:"center"});
    };
    const version = ++forecastVersion;
    const move = read("moveCost");
    const scheduled = extra && !skipIfShort ? project(m, schedule, plans, horizon, delay) : null;
    const hasDraft = () => !!cost && (form.elements.when.value !== extraDate ||
      Math.round(form.elements.surprise.valueAsNumber * 100) !== cost);
    form.oninput = () => {
      move.hidden = true;
      activeDay?.(+select.value);
    };
    move.hidden = true;
    if (scheduled && low.balance < buffer) {
      import("./inspector.mjs").then(({firstMove}) => {
        if (!move.isConnected || version !== forecastVersion || hasDraft()) return;
        const better = firstMove(scheduled, buffer, extra, extraDate);
        if (better) {
          move.hidden = false;
          move.textContent = "Move " + short(extra) + " to " + day(better) + " to cover " + (buffer ? "the buffer" : "all payments") + " →";
          move.onclick = () => applyCost(extra, better);
        }
      }).catch(() => {}); // The original cost and calendar still work offline.
    }
    const showStudy = async () => {
      const opening = payRoot.hidden;
      setCalendar(false, true);
      const currentTurn = turn;
      payRoot.innerHTML = '<p role="status">Comparing paydays…</p>';
      try {
        const {mountPaydays} = await import("./paydays.mjs");
        if (!payRoot.isConnected || turn !== currentTurn) return;
        mountPaydays(payRoot, {month:m, schedule, plans, horizon, extra, extraDate, skipIfShort, buffer}, {
          money:short, day, chosen,
          preview: n => { chosen = n; },
          apply(n) {
            delay = n;
            setCalendar(false);
            render();
            read(n ? "latePay" : "onTime").focus({preventScroll:true});
            main.scrollIntoView({block:"start", behavior:"instant"});
          },
        });
        if (opening) main.scrollIntoView({block:"start", behavior:"instant"});
      } catch {
        if (turn === currentTurn) payRoot.innerHTML = '<p role="status">Comparison unavailable. Choose Forecast to try a delay there.</p>';
      }
    };
    if (payToggle) payToggle.onclick = () => { if (payRoot.hidden) showStudy(); };
    const showCalendar = async (fromDetails = false) => {
      const opening = calendarRoot.hidden;
      setCalendar(true);
      const currentTurn = turn;
      calendarRoot.innerHTML = '<p role="status">Opening calendar…</p>';
      try {
        const {mountCalendar} = await import("./calendar.mjs");
        if (!root.isConnected || turn !== currentTurn) return;
        const result = project(m, schedule, plans, horizon, delay);
        mountCalendar(calendarRoot, {
          result, buffer, selected: r.days[+read("inspectDay").value].date,
          extra, extraDate, fromDetails,
          onSelect(date) {
            select.value = r.days.findIndex(d => d.date === date);
            syncPoint();
          },
          onApply: applyCost,
          replacing: cost && !extra ? short(cost) + " on " + day(extraDate) : "",
        });
        if (fromDetails) read("calCost")?.focus({preventScroll:true});
        if (opening) requestAnimationFrame(() => {
          if (!root.isConnected || turn !== currentTurn) return;
          const header = innerWidth > 880 ? 20 : document.querySelector("header").getBoundingClientRect().bottom + 8;
          const top = main.getBoundingClientRect().top;
          if (top > header + 4 || top < header)
            window.scrollTo({top:scrollY + top - header, behavior:"instant"});
        });
        if (skipIfShort) calendarRoot.insertAdjacentHTML("afterbegin",
          "<p>Room reserves all savings transfers. The chart still skips unfunded transfers.</p>");
      } catch {
        calendarRoot.innerHTML = '<p role="status">Calendar unavailable. Return to Forecast to try another date there.</p>';
      }
    };
    read("showCalendar").onclick = () => {
      if (calendarRoot.hidden) showCalendar();
    };
    const close = r.days.find(d => d.date === low.date).balance;
    const describe = low.label + " · " + day(low.date) + ". " +
      (close !== low.balance ? "The dot marks the low before deposits. Day close " + short(close) + ". " : "") +
      (buffer ? (low.balance < buffer ? short(buffer - low.balance) + " below buffer." : "Buffer covered for " + horizon + " days.") :
        !r.gap ? "No shortfall in " + horizon + " days." :
        r.gap !== low ? "First shortfall " + day(r.gap.date) + " · " + r.gap.label + "." : "Below zero.");
    const amount = read("cashReadout").firstElementChild;
    amount.classList.toggle("loss", low.balance < 0);
    amount.innerHTML = fmtHero(low.balance);
    read("lowEvent").textContent = describe;
    read("cashReadout").classList.toggle("breach", !!r.gap);
    read("cashPlot").classList.toggle("negative", !!r.gap);
    const plot = cashPlot(r, original, buffer);
    read("cashPlot").innerHTML = plot.html;
    const select = read("inspectDay");
    const tip = read("cashTip");
    select.max = horizon - 1;
    if (keepDay !== true || panel.hidden) select.value = r.days.findIndex((d) => d.date === low.date);
    const dot = read("cashPlot").querySelector(".inspect-dot");
    let activeDay;
    const syncPoint = (showTip = false) => {
      const idx = Math.max(0, Math.min(horizon - 1, +select.value));
      const point = r.days[idx];
      const line = day(point.date) + (point.minimum < point.balance ? " · low " + short(point.minimum) + " · " : " · ") + "close " + short(point.balance);
      read("dailyValue").textContent = line;
      read("dailyValue").toggleAttribute("data-swing", point.minimum < point.balance);
      activeDay?.(idx);
      select.setAttribute("aria-valuetext", line);
      const frac = idx / Math.max(1, horizon - 1);
      const x = 12 + 716 * frac;
      read("cashCursor").setAttribute("d", "M" + x + " 8V200");
      dot.style.left = 100*x/740 + "%";
      dot.style.top = "calc(var(--plot)*" + plot.heights[idx] + ")";
      const tag = read("cashPlot").querySelector(".point-tag");
      tag.hidden = showTip || point.minimum < point.balance || point.balance !== low.balance;
      tag.textContent = short(point.balance);
      tag.style.left = "clamp(52px, " + 100*x/740 + "%, 100% - 52px)";
      tag.style.top = "calc(var(--plot)*" + plot.heights[idx] + (plot.heights[idx] < .4 ? " + 25px)" : " - 26px)");
      // Once a day is pinned, keep the corresponding part of a long
      // forecast visible. Never shift a pointer target on hover.
      if (!panel.hidden && calendarRoot.hidden) {
        const n = items.findIndex(item => item.date >= point.date);
        const first = Math.max(0, Math.min(n < 0 ? items.length : n - 2, items.length - 6));
        windowOfEvents(first);
      }
      for (const item of read("timeline").children)
        item.toggleAttribute("data-day", item.dataset.date === point.date);
      if (tip) {
        tip.hidden = !showTip;
        if (showTip) {
          const changes = r.events.filter(e => e.date === point.date);
          tip.innerHTML = `<b>${line}</b>` + changes.slice(0, 3)
            .map(e => `<span>${e.label} <b>${short(e.amount)}</b></span>`).join("") +
            (changes.length > 3 ? `<small>+${changes.length - 3} more</small>` : "");
          const edge = tip.offsetWidth / 2;
          tip.style.left = Math.max(edge, Math.min(graph.clientWidth - edge, graph.clientWidth * x / 740)) + "px";
        }
      }
    };
    const updatePanel = async (scroll = false) => {
      const request = ++revision;
      trace.setAttribute("aria-expanded", !panel.hidden);
      trace.textContent = panel.hidden ? "Details" : "Hide";
      if (panel.hidden) return;
      panel.textContent = "Loading activity…";
      try {
        const { mountInspector } = await import("./inspector.mjs");
        if (request !== revision || !panel.isConnected) return;
        activeDay = mountInspector(panel, {
          result: r, buffer, day, money: short, skipIfShort,
          scheduled,
          extra, extraDate, hasDraft, calendar: () => showCalendar(true), apply: applyCost,
          pick(idx) { select.value = idx; syncPoint(); },
        });
        activeDay(+select.value);
        if (scroll) window.scrollBy({
          top:trace.getBoundingClientRect().top - Math.max(80, innerHeight - 555),
          behavior:"instant",
        });
      } catch {
        panel.textContent = "Couldn’t load day details. Close and open them to retry.";
      }
    };
    trace.onclick = () => {
      activeDay = null;
      panel.hidden = !panel.hidden;
      if (panel.hidden) windowOfEvents(0);
      syncPoint();
      updatePanel(!panel.hidden);
    };
    updatePanel();
    select.oninput = () => syncPoint(panel.hidden);
    select.onblur = () => { tip.hidden = true; };
    const graph = read("cashPlot").querySelector("svg");
    const pickFromEvent = (e, showTip) => {
      const rect = graph.getBoundingClientRect();
      if (!rect.width) return;
      const idx = Math.max(
        0,
        Math.min(
          horizon - 1,
          Math.round(((horizon - 1) * (((e.clientX - rect.left) * 740) / rect.width - 12)) / 716),
        ),
      );
      select.value = idx;
      syncPoint(showTip);
    };
    graph.onclick = (e) => pickFromEvent(e, true);
    graph.onpointermove = (e) => {
      // Scrolling the linked day into view can dispatch a synthetic hover
      // in WebKit. Keep the keyboard selection until a click or focus change.
      if (panel.hidden && e.pointerType === "mouse" && document.activeElement !== select) pickFromEvent(e, true);
    };
    graph.onpointerleave = () => {
      if (tip) tip.hidden = true;
    };
    read("delta").textContent = compare
      ? `Original low ${short(original.low.balance)} (dashed). ${delay ? "Paydays shift from " + day(schedule.payday) + " to " + day(dateAt(schedule.payday, delay)) + ". " : ""}${extra ? "Includes " + short(extra) + " on " + day(extraDate) + "." : ""}`
      : `Daily closing balances${r.income ? " · Green dots mark paydays" : ""}`;
    if (low.balance < buffer) read("delta").textContent += " · Shading marks dips below " + (buffer ? short(buffer) : "zero") + ".";
    const row = (e,i) =>
      `<button class="cash-row" type="button" data-date="${e.date}" aria-controls="inspectDay" title="Inspect ${day(e.date)} on chart"><i class="round ${categories[e.label]||"other"}">${glyph(categories[e.label]||"receipt-text")}</i><span class="movement"><b>${e.label}</b><span>${day(e.date)}</span></span><strong class="${i && e.amount > 0 ? "gain" : ""}">${i && e.amount > 0 ? "+" : ""}${trial ? short(e.amount) : cents(e.amount)}</strong></button>`;
    const items = [
      { date: start, label: "Opening cash", amount: schedule.opening },
      ...r.events,
    ];
    let firstEvent;
    const windowOfEvents = first => {
      if (first === firstEvent) return;
      firstEvent = first;
      read("timeline").innerHTML = items.slice(first, first + 6).map((e,i) => row(e, first+i)).join("");
    };
    windowOfEvents(0);
    read("timeline").onclick = event => {
      const item = event.target.closest(".cash-row");
      if (!item) return;
      setCalendar(false);
      select.value = r.days.findIndex(d => d.date === item.dataset.date);
      select.focus({preventScroll:true});
      const rect = select.getBoundingClientRect();
      if (rect.bottom > innerHeight - 90 || rect.top < graph.clientHeight + 65)
        select.scrollIntoView({block:"center"});
      syncPoint(true);
    };
    syncPoint(false);
    const now = new Date();
    const today = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const period = nextPayday(r, !sample && today.startsWith(m) ? today : start);
    const focusDay = period?.low.date;
    if (period) {
      const { opening, start: from, payday, low: beforePay } = period;
      const when = payday ? `Before the ${day(payday)} paycheque` : `No pay through ${day(r.days.at(-1).date)}`;
      const detail = from === start ? `${short(opening - beforePay.balance)} out` : `${day(from)} opening ${short(opening)}`;
      const reason = beforePay.label === "Opening cash" ? "at opening" : `after ${beforePay.label.toLowerCase()}`;
      read("untilPay").innerHTML =
        `${when} · ${detail}<br><strong class="${beforePay.balance < 0 ? "loss" : ""}">${short(beforePay.balance)} low</strong> ${reason} on ${day(focusDay)}.`;
    } else {
      read("untilPay").textContent = "Choose a longer forecast to include today.";
    }
    const calendar = read("cf-more"), days = read("allDays");
    calendar.querySelector("summary").textContent = focusDay ? "Full calendar · view " + day(focusDay) : "Full calendar";
    days.innerHTML = r.days
      .map((d) => {
        const labels = r.events
          .filter((e) => e.date === d.date)
          .map((e) => e.label + " " + short(e.amount))
          .join(" · ");
        const minimum = d.minimum < d.balance ? " · Low " + short(d.minimum) : "";
        return `<div class="cash-row"${d.date === focusDay ? " data-selected" : ""}><span>${day(d.date)}</span><b>${labels || "No movement"}${minimum}</b><strong>${cents(d.balance)}</strong></div>`;
      })
      .join("");
    const revealDay = () => {
      const row = days.querySelector("[data-selected]");
      if (calendar.open && row)
        days.scrollTop += row.getBoundingClientRect().top - days.getBoundingClientRect().top;
    };
    calendar.ontoggle = revealDay;
    revealDay();
    const summary = [
      ["Income", r.income],
      ["Outflows", r.out],
      ["Closing cash", r.balance],
      trial ? ["Opening", r.opening] : [r.unfunded.length ? "Savings if funded" : "Savings", r.savings],
    ];
    const change = r.balance - r.opening;
    if (!compact) {
      const net = (change > 0 ? "+" : "") + short(change);
      const vista = read("vista");
      // Lead with the first negative event. If the account stays solvent,
      // show the first dip under the requested minimum instead.
      const warning = r.gap || (r.opening < buffer
        ? {date: start, label: "Opening cash", balance: r.opening}
        : buffer && r.events.find(e => e.balance < buffer));
      vista.classList.toggle("at-risk", !!warning);
      vista.innerHTML = warning ? `<span>${r.gap ? "First shortfall" : "Below " + short(buffer) + " buffer"} · ${day(warning.date)}</span>
        <strong>${fmtHero(warning.balance)}</strong>
        <div><button type="button" id="showRisk">${glyph("chart-line")}${warning.label} →</button></div>
        <span class="date-window">${horizon} days · Projected close ${short(r.balance)}</span>` : `<span>Projected balance</span>
        <strong>${fmtHero(r.balance)}</strong>
        <div><b>${net}</b> over ${horizon} days</div>
        <span class="date-window">${glyph("calendar-days")} ${day(start)} – ${day(r.days.at(-1).date)}, ${r.days.at(-1).date.slice(0,4)}</span>`;
      if (warning) read("showRisk").onclick = () => {
        setCalendar(false);
        select.value = r.days.findIndex(d => d.date === warning.date);
        select.focus({preventScroll:true});
        select.scrollIntoView({block:"center"});
        syncPoint(true);
      };
    }
    const marks = ["briefcase-business","receipt-text","wallet","piggy-bank"];
    if (trial) {
      // Read the three cash components in order, even on a narrow screen.
      summary.unshift(summary.pop());
      marks.unshift("wallet");
    }
    const expanded = read("allocation")?.open;
    read("cf-summary").innerHTML =
      summary.map(([key,value],index) => compact
        ? `<div><span>${key}</span><strong>${short(value)}</strong></div>`
        : index===(trial ? 3 : 2) ? "" : `<div><i class="round ${marks[index]}">${glyph(marks[index])}</i><span>${key}</span><strong>${short(value)}</strong></div>`).join("") +
      (r.unfunded.length ? `<p>Funding needed on ${day(r.unfunded[0].date)}. The ${short(schedule.transfer)} transfer would take cash below zero. Choose “Skip if short” to compare.</p>` : "") +
      (r.skipped.length ? `<p>Skipped ${r.skipped.length} transfer${r.skipped.length > 1 ? "s" : ""} for insufficient cash. First skipped on ${day(r.skipped[0].date)}.</p>` : "") +
      (schedule.target
        ? `<p>Goal of ${short(schedule.target)} · ${r.reached ? "Projected by " + day(r.reached) : r.unfunded.length ? "Conditional on funding" : short(schedule.target - r.savings) + " remaining at day " + horizon}${r.gap ? " · Resolve the cash shortfall first." : ""}</p>`
        : "");
    if (trial) read("cf-summary").firstElementChild.querySelector("strong").classList.toggle("loss", r.opening < 0);
    if (!compact && r.out) {
      read("cf-summary").insertAdjacentHTML("beforeend", allocation(r));
      read("allocation").open = !!expanded;
    }
    for (const btn of root.querySelectorAll("[data-span]"))
      btn.setAttribute("aria-pressed", +btn.dataset.span === horizon);
    read("latePay").textContent = delay === 1 ? "1 day late" : (delay || 7) + " days late";
    read("latePay").setAttribute("aria-pressed", !!delay);
    read("onTime").setAttribute("aria-pressed", !delay);
    read("costForm").elements.when.max = dateAt(start, horizon - 1);
    read("undoExtra").hidden = !cost;
    if (!payRoot.hidden) showStudy();
    if (!calendarRoot.hidden) showCalendar();
  }
  if (read("fundingMode")) read("fundingMode").onchange = render;
  root.querySelectorAll("[data-span]").forEach(
    (btn) =>
      (btn.onclick = () => {
        horizon = +btn.dataset.span;
        render(true);
      }),
  );
  read("onTime").onclick = () => {
    if (sample && delay) count("compare");
    delay = 0;
    render();
  };
  read("latePay").onclick = () => {
    if (delay) return;
    chosen = delay = 7;
    if (sample) count("shift");
    render();
  };
  read("extraCost").onclick = () => {
    read("costForm").hidden = !read("costForm").hidden;
    read("extraCost").setAttribute("aria-expanded", !read("costForm").hidden);
  };
  read("costForm").onsubmit = (e) => {
    e.preventDefault();
    cost = Math.round(e.target.elements.surprise.valueAsNumber * 100);
    extraDate = e.target.elements.when.value;
    render();
  };
  read("undoExtra").onclick = () => {
    cost = 0;
    extraDate = start;
    form.elements.when.value = start;
    render();
  };
  render();
  if (location.hash === "#overview/compare") payToggle?.click();
  if (!compact && location.hash === "#overview/day") trace.click();
  if (!compact && location.hash === "#overview/calendar") {
    read("showCalendar").click();
  }
}
