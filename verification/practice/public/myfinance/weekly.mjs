// Seven-day windows start at the first forecast/plan date. The graph always
// shows the full ledger for context while the row filters intersect.
const step = 86400000;
const label = iso => new Date(iso + "T00:00Z").toLocaleDateString("en-CA", {
  timeZone:"UTC", month:"short", day:"numeric"
});
const cad = new Intl.NumberFormat("en-CA", {maximumFractionDigits:2});
const cash = cents => "C$" + cad.format(cents / 100);
export function byWeek(start, length, entries) {
  if (!Number.isInteger(length) || length < 1 || length > 90)
    throw RangeError("Expected a forecast of up to 90 days.");
  const origin = Date.parse(start);
  const iso = i => new Date(origin + i * step).toISOString().slice(0,10);
  const weeks = Array.from({length:Math.ceil(length/7)}, (_, i) => ({
    start:iso(i*7), end:iso(Math.min(length - 1,i*7+6)), income:0, out:0
  }));
  for (const {date, amount} of entries) {
    const offset = (Date.parse(date)-origin)/step;
    if (!Number.isInteger(offset) || offset < 0 || offset >= length || iso(offset) !== date ||
      !Number.isSafeInteger(amount)) throw RangeError("Expected a dated amount in cents.");
    const bucket = weeks[Math.floor(offset / 7)];
    if (amount > 0) bucket.income += amount;
    else bucket.out -= amount;
  }
  return weeks;
}
export function weeklyView(host, {start, length, entries, recorded = false, select}) {
  if (!document.getElementById("weeklyStyles")) {
    const sheet = document.createElement("link");
    sheet.id = "weeklyStyles";
    sheet.rel = "stylesheet";
    sheet.href = "/myfinance/weekly.css?v=52";
    document.head.append(sheet);
  }
  const groups = byWeek(start, length, entries);
  const peak = Math.max(1,...groups.flatMap(w=>[w.income,w.out]));
  const title = recorded ? "Recorded spending" : "Cash by week";
  const range = w => label(w.start) + (w.start === w.end ? "" : " – " + label(w.end));
  const bar = n => '<i style="height:' + 100*n/peak + '%"></i>';
  const summary = w => (recorded ? "" : cash(w.income) + " in · ") + cash(w.out) + " out";
  host.className = "week-plot";
  host.innerHTML = `<div class="week-title"><h3>${title}</h3><button type="button" disabled>All weeks</button></div>
    <div class="week-legend">${recorded ? "" : "<span>Income</span>"}<span>Outflows</span></div>
    <div role="group" aria-label="Filter by week" class="week-bars" data-size="${groups.length>8?"dense":groups.length>5?"medium":"normal"}">${groups.map((w,i)=>
      `<button type="button" aria-pressed="false" aria-label="${range(w)}, ${summary(w)}" data-week="${i}">
        <span>${recorded ? "" : bar(w.income)}${bar(w.out)}</span>
        <small>${label(w.start)}</small></button>`).join("")}</div>
    <output></output>`;
  const row = host.querySelector(".week-bars");
  const reset = host.querySelector(".week-title button");
  const readout = host.querySelector("output");
  const total = groups.reduce((n, w) => n + w.out, 0);
  const hint = cash(total) + " out · Select a week to filter.";
  readout.textContent = hint;
  function apply(button) {
    for (const b of row.children) b.setAttribute("aria-pressed", String(b===button));
    const week = button && groups[Number(button.dataset.week)];
    readout.textContent = week ? range(week) + " · " + summary(week) : hint;
    if (!week && document.activeElement === reset)
      row.firstChild.focus({preventScroll:true});
    reset.disabled = !week;
    select(week);
  }
  reset.onclick = () => apply(null);
  for (const b of row.children)
    b.onclick = () => apply(b.getAttribute("aria-pressed")==="true" ? null : b);
}
