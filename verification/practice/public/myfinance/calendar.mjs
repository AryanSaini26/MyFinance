// All payments, including this trial purchase, clear before same-day deposits.
// A purchase on i reduces each minimum from i onwards by the same number of
// cents. An earlier breach is separate: waiting cannot fix one that already
// happened. Skipped transfers would change the schedule, invalidating the bound.
export function spendingRoom(result, buffer = 0) {
  if (!Number.isSafeInteger(buffer) || buffer < 0) throw RangeError("Invalid cash buffer.");
  if (result.skipped?.length) throw Error("Use scheduled transfers to compare dates.");
  let prior = null;
  const days = result.days.map(({date, minimum}) => {
    if (!Number.isSafeInteger(minimum)) throw RangeError("Missing intraday minimum.");
    const row = {date, minimum, prior};
    if (!prior && minimum < buffer) prior = {date, minimum};
    return row;
  });
  let low;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i];
    if (!low || d.minimum <= low.minimum) low = d;
    d.lowDate = low.date;
    d.floor = low.minimum;
    d.room = Math.max(0, d.floor - buffer);
  }
  return days;
}

export function purchaseAt(days, date, amount) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1e9)
    throw RangeError("Enter a cost from C$0.01 to C$10,000,000.");
  const index = days.findIndex(d => d.date === date);
  if (index < 0) throw RangeError("Choose a day in the forecast.");
  const day = days[index];
  const fits = day.room >= amount;
  const next = fits ? null : days.find((d, i) => i > index && d.room >= amount) || null;
  return {day, fits, next, minimum: day.floor - amount, protected: fits && !day.prior};
}

const decimal = new Intl.NumberFormat("en-CA", {maximumFractionDigits:2});
const cash = cents => (cents < 0 ? "−" : "") + "C$" + decimal.format(Math.abs(cents) / 100);
const format = parts => {
  const f = new Intl.DateTimeFormat("en-CA", {timeZone:"UTC", ...parts});
  return iso => f.format(new Date(iso + "T00:00:00Z"));
};
const day = format({month:"short", day:"numeric"});
const weekday = format({weekday:"short", month:"short", day:"numeric"});
const month = format({month:"long", year:"numeric"});
const dow = iso => new Date(iso + "T00:00:00Z").getUTCDay();
const num = iso => Number(iso.slice(-2));
const period = iso => iso.slice(0, 7);
// Preserve a cost being typed while changing 30/60/90 days. A different
// forecast has a different host, and applying a purchase clears the draft.
const drafts = new WeakMap();
const caret = back => `<svg aria-hidden="true" class="mf-icon" viewBox="0 0 24 24"><path d="${back ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"}"/></svg>`;

export function mountCalendar(root, {result, buffer = 0, selected, extra = 0, extraDate, fromDetails = false, replacing = "", onApply, onSelect}) {
  if (result.skipped?.length || !result.days.length) {
    root.textContent = "Use a forecast with all transfers scheduled to compare purchase dates.";
    return;
  }
  if (!document.getElementById("calendarStyles")) {
    const link = document.createElement("link");
    link.id = "calendarStyles";
    link.rel = "stylesheet";
    link.href = "/myfinance/calendar.css?v=52";
    document.head.append(link);
  }
  const days = spendingRoom(result, buffer);
  const end = days.at(-1).date;
  const paydays = new Set(result.events.filter(e => e.label === "Paycheque").map(e => e.date));
  const pages = [...new Set(days.map(d => period(d.date)))];
  const draft = drafts.get(root);
  const resized = draft && draft.end !== end && draft.extra === extra && draft.extraDate === extraDate;
  const start = fromDetails ? selected : resized ? draft.date : extra && extraDate ? extraDate : selected;
  let index = start > end ? days.length - 1 : Math.max(0, days.findIndex(d => d.date === start));
  const breached = days.find(d => d.minimum < buffer);
  let lastSelection;
  const field = id => root.querySelector("#" + id);
  const floor = buffer ? cash(buffer) + " buffer" : "zero";
  root.innerHTML = `<div class="purchase-calendar">
    ${replacing ? `<p role="status">Applying a new cost replaces ${replacing} outside this forecast.</p>` : ""}
    <div class="cal-input">
      <label>Extra cost · CAD<input id="calCost" name="purchase" inputmode="decimal" type="number" min=".01" step=".01" max="10000000" required value="${extra ? extra / 100 : 250}" aria-describedby="calHelp"></label>
      <div><span id="calWhen"></span><strong id="calRoom"></strong></div>
    </div>
    <div class="cal-head">
      <div><button id="calPrevMonth" type="button" aria-label="Previous month">${caret(true)}</button>
      <b id="calMonth"></b>
      <button id="calNextMonth" type="button" aria-label="Next month">${caret(false)}</button></div>
      <div class="cal-key"><span id="calFits"><i></i>${breached ? "Later room" : "Fits"}</span>${paydays.size ? '<span><i class="cal-pay"></i>Payday</span>' : ""}</div>
    </div>
    <table role="grid" aria-labelledby="calMonth" aria-describedby="calKeys">
      <thead><tr>${["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d => "<th scope='col'>" + d + "</th>").join("")}</tr></thead>
      <tbody id="calDays"></tbody>
    </table>
    <span id="calKeys">Use the arrow keys to select a date. Page Up and Page Down change months.</span>
    <div class="cal-answer">
      <div id="calOutcome" role="status" aria-atomic="true"></div>
      <div class="cal-actions">
        <button type="button" id="calNext"></button>
        <button type="button" id="calApply"></button>
      </div>
    </div>
    <p id="calHelp">Room protects ${buffer ? "your " + floor + " and " : ""}scheduled payments through ${day(end)}. Purchases clear before same-day deposits.${extra ? " Applying replaces the existing extra cost." : ""}</p>
  </div>`;
  const input = field("calCost"), grid = field("calDays");
  if (resized) input.value = draft.value;
  if (breached) root.querySelector(".purchase-calendar").classList.add("cal-conditional");
  const next = field("calNext"), apply = field("calApply"), status = field("calOutcome");
  const prevMonth = field("calPrevMonth"), nextMonth = field("calNextMonth");
  const cost = () => {
    const value = input.valueAsNumber, cents = Math.round(value * 100);
    return input.validity.valid && cents >= 1 && cents <= 1e9 && cents / 100 === value ? cents : null;
  };

  function calendar(amount) {
    const date = days[index].date, key = period(date);
    const visible = days.filter(d => period(d.date) === key);
    field("calMonth").textContent = month(date);
    prevMonth.hidden = nextMonth.hidden = pages.length === 1;
    prevMonth.disabled = key === pages[0];
    nextMonth.disabled = key === pages.at(-1);
    const cells = Array(dow(visible[0].date)).fill('<td aria-hidden="true"></td>');
    for (const d of visible) {
      const active = date === d.date;
      const fits = amount && d.room >= amount;
      const payday = paydays.has(d.date);
      const accessible = weekday(d.date) + (payday ? ", payday" : "") + ", " + cash(d.room) + " room from this date" +
        (d.prior ? buffer ? ", below buffer earlier" : ", earlier shortfall" : "") +
        (amount ? fits ? ", fits from here" : ", insufficient room" : "");
      cells.push(`<td aria-selected="${active}"><button type="button" tabindex="${active ? 0 : -1}" data-cal-day="${d.date}" aria-label="${accessible}"${fits ? " data-fits" : ""}>
        ${num(d.date)}${payday ? '<i aria-hidden="true" class="cal-pay"></i>' : ""}</button></td>`);
    }
    while (cells.length % 7) cells.push('<td aria-hidden="true"></td>');
    let html = "";
    for (let i = 0; i < cells.length; i += 7) html += "<tr>" + cells.slice(i, i + 7).join("") + "</tr>";
    grid.innerHTML = html;
  }

  function render(focus = false) {
    const d = days[index], amount = cost();
    drafts.set(root, {end, extra, extraDate, date:d.date, value:input.value});
    calendar(amount);
    field("calWhen").textContent = "Room from " + weekday(d.date);
    field("calRoom").textContent = cash(d.room);
    if (lastSelection !== d.date) {
      lastSelection = d.date;
      onSelect?.(d.date);
    }
    field("calFits").hidden = !amount;
    input.setAttribute("aria-invalid", !amount);
    if (focus) grid.querySelector("[tabindex='0']").focus();
    next.hidden = true;
    apply.hidden = !amount;
    if (!amount) {
      status.textContent = "Enter C$0.01 to C$10,000,000, with up to two decimal places.";
      return;
    }
    const check = purchaseAt(days, d.date, amount);
    const target = buffer ? "your " + floor : "zero";
    const short = buffer - check.minimum;
    const headline = check.fits
      ? (d.prior ? "Room from this date only" : "Fits on " + day(d.date))
      : cash(short) + " below " + target;
    const detail = d.lowDate === d.date && paydays.has(d.date)
      ? "The balance reaches " + cash(check.minimum) + " before your " + day(d.date) + " paycheque."
      : "Lowest balance after purchase · " + cash(check.minimum) + " on " + day(d.lowDate) + ".";
    const earlier = result.low.date < d.date && result.low.balance < check.minimum && !d.prior
      ? "The earlier low of " + cash(result.low.balance) + " on " + day(result.low.date) + " stays on the chart." : "";
    const warning = d.prior
      ? "Your plan already falls below " + target + " on " + day(d.prior.date) + ". A later purchase cannot fix that."
      : breached ? "Even without this purchase, the plan falls below " + target + " on " + day(breached.date) + "." : earlier;
    const unavailable = !check.fits && !check.next ? " No later date fits through " + day(end) + "." : "";
    status.innerHTML = `<b${check.protected ? ' class="gain"' : ""}>${headline}</b>
      <span>${detail}${unavailable}</span>${warning ? `<span class="cal-warning">${warning}</span>` : ""}`;
    if (check.next) {
      next.hidden = false;
      next.className = check.next.prior ? "" : "primary";
      next.textContent = (check.next.prior ? "Check " : "Try ") + weekday(check.next.date);
      next.onclick = () => choose(days.indexOf(check.next));
    }
    apply.textContent = check.protected ? "Apply to forecast" : "Preview on chart";
    apply.className = check.protected ? "primary" : "";
  }

  function choose(i) {
    index = Math.max(0, Math.min(days.length - 1, i));
    render(true);
  }
  function moveMonth(direction) {
    const date = days[index].date;
    const key = pages[pages.indexOf(period(date)) + direction];
    if (!key) return;
    const available = days.filter(d => period(d.date) === key);
    const target = available.find(d => num(d.date) >= num(date)) || available.at(-1);
    choose(days.indexOf(target));
  }
  prevMonth.onclick = () => moveMonth(-1);
  nextMonth.onclick = () => moveMonth(1);
  grid.onclick = event => {
    const button = event.target.closest("[data-cal-day]");
    if (button) choose(days.findIndex(d => d.date === button.dataset.calDay));
  };
  grid.onkeydown = event => {
    const start = index - dow(days[index].date);
    const positions = {
      ArrowRight:index+1, ArrowLeft:index-1, ArrowDown:index+7, ArrowUp:index-7,
      Home:event.ctrlKey ? 0 : start, End:event.ctrlKey ? days.length-1 : start+6,
    };
    if (Object.hasOwn(positions, event.key)) {
      event.preventDefault();
      choose(positions[event.key]);
    } else if (["PageDown","PageUp"].includes(event.key)) {
      event.preventDefault();
      moveMonth(event.key === "PageDown" ? 1 : -1);
    }
  };
  input.oninput = () => render();
  apply.onclick = () => {
    const amount = cost();
    if (!amount) return;
    drafts.delete(root);
    onApply(amount, days[index].date);
  };
  render();
}
