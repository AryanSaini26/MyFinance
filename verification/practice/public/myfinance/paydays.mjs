import { project, dateAt, weeklyLimit } from "./cashflow.mjs";

// Re-run the actual ledger including conditional savings. The first failure
// bounds the safe prefix. A later delay can skip a transfer and pass again.
export function paydayStudy({month, schedule, plans, horizon, extra, extraDate, skipIfShort, buffer}) {
  const cases = Array.from({length:15}, (_, delay) => {
    const r = project(month, schedule, plans, horizon, delay, extra, extraDate, {skipIfShort});
    const dips = r.days.filter(d => d.minimum < buffer);
    return {
      date: dateAt(schedule.payday, delay), low: r.low, balance:r.balance, income:r.income,
      count:dips.length, first:dips[0]?.date, skipped:r.skipped.length,
      limit: skipIfShort ? null : weeklyLimit(r, schedule.weekly, buffer),
    };
  });
  const first = cases.findIndex(c => c.count);
  return {cases, safeThrough:first < 0 ? cases.length - 1 : first - 1};
}

export function mountPaydays(host, options, {money, day, chosen, preview, apply}) {
  if (!document.getElementById("payStyles")) {
    const link = document.createElement("link");
    link.id = "payStyles";
    link.rel = "stylesheet";
    link.href = "/myfinance/paydays.css?v=56";
    document.head.append(link);
  }
  const {cases, safeThrough} = paydayStudy(options);
  const {buffer, horizon, schedule} = options;
  const floor = buffer ? money(buffer) : "zero";
  const basis = cases[0];
  const length = n => n + (n === 1 ? " day" : " days");
  const headline = safeThrough < 0 ? "Even on time, cash falls below " + floor :
    safeThrough === 0 ? "One day late puts cash at risk" :
    safeThrough === 14 ? "All 15 scenarios meet the minimum" :
    "Room for a " + safeThrough + "-day delay";
  const context = safeThrough < 0 ? "The first dip is " + day(basis.first) + ". Check each delay below." :
    safeThrough === 14 ? "Cash stays at or above " + floor + " with delays up to 14 days." :
    "The first dip below " + floor + " is " + day(cases[safeThrough+1].first) + " if pay arrives " + length(safeThrough + 1) + " late.";
  const cells = cases.map(c => '<i data-risk="' + !!c.count + '"></i>').join("");
  host.innerHTML = `<div class="delay-intro"><h3>${headline}</h3><p>${context}</p></div>
    <div class="delay-tools">
      <div class="delay-choice"><button id="lessDelay" type="button" aria-label="One day earlier">−</button>
      <label for="delayDays" id="delayName"></label>
      <button id="moreDelay" type="button" aria-label="One day later">+</button></div>
      <div class="delay-rail">
        <div class="delay-steps" aria-hidden="true">${cells}</div>
        <input id="delayDays" aria-label="Days to delay every payday" type="range" min="0" max="14" step="1" value="${chosen}">
      </div>
      <div class="delay-labels" aria-hidden="true"><span>On time</span><span>7 days</span><span>14 days</span></div>
    </div>
    <div id="payResult" aria-live="polite" aria-atomic="true"></div>
    <button type="button" id="applyDelay"></button>
    <p class="delay-note">Shifts every payday for this ${horizon}-day forecast. Payments come first, even on payday. Your saved schedule stays the same.</p>`;
  const el = s => host.querySelector("#" + s);
  const slider = el("delayDays");
  const label = n => n ? length(n) + " late" : "On time";
  function render() {
    const n = +slider.value;
    preview(n);
    const pick = cases[n];
    const name = label(n) + " · " + day(pick.date);
    slider.setAttribute("aria-valuetext", name);
    el("delayName").textContent = name;
    el("lessDelay").disabled = !n;
    el("moreDelay").disabled = n === 14;
    const row = (title, show) => `<tr><th scope="row">${title}</th><td>${show(basis)}</td><td>${show(pick)}</td></tr>`;
    const change = basis.income - pick.income;
    const hint = pick.count
      ? "First dip on " + day(pick.first) + ". " + (pick.limit == null
        ? "Lowest point is " + money(buffer - pick.low.balance) + " below " + floor + "."
        : "A weekly limit of " + money(pick.limit) + " would keep cash at or above " + floor + ".")
      : "All " + horizon + " days stay at or above " + floor + ".";
    el("payResult").innerHTML = `
      <table aria-label="Payday comparison in Canadian dollars">
        <thead><tr><th scope="col">Cash · CAD</th><th scope="col">On time</th><th scope="col">${n ? label(n) : "Preview"}</th></tr></thead>
        <tbody>${row("Lowest", c => money(c.low.balance) + "<small>" + day(c.low.date) + "</small>")}
        ${row("Below " + floor, c => length(c.count))}
        ${row("Closing", c => money(c.balance))}
        ${options.skipIfShort ? row("Skipped transfers", c => c.skipped) : ""}</tbody>
      </table>
      <p class="delay-impact" data-risk="${!!pick.count}">${hint}
      ${change ? money(change) + " of pay moves beyond " + day(dateAt(options.month+"-01", horizon-1)) + "." : ""}</p>`;
    el("applyDelay").textContent = "Preview " + day(pick.date) + " payday on chart";
  }
  slider.oninput = render;
  el("lessDelay").onclick = () => { slider.stepDown(); render(); };
  el("moreDelay").onclick = () => { slider.stepUp(); render(); };
  el("applyDelay").onclick = () => apply(+slider.value);
  render();
}
