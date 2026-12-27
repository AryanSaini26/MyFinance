import { spendingRoom, purchaseAt } from "./calendar.mjs";

export function firstMove(scheduled, buffer, extra, extraDate) {
  if (!extra || !scheduled) return null;
  const quote = purchaseAt(spendingRoom(scheduled, buffer), extraDate, extra);
  if (quote.next?.prior || quote.fits) return null;
  return quote.next?.date ?? null;
}

// Subtract a purchase once. The balance audit includes the current trial.
// To move that same purchase, quote against the schedule before the trial.
export function traceIndex(result, buffer, scheduled, extra = 0, extraDate) {
  const byDate = new Map();
  for (const e of result.events) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const skipped = new Map(result.skipped.map(s => [s.date, s]));
  const changed = result.days.map(d => byDate.has(d.date) || skipped.has(d.date));
  const next = [];
  let later = -1;
  for (let i = changed.length - 1; i >= 0; --i) {
    next[i] = later;
    if (changed[i]) later = i;
  }
  const room = result.skipped.length ? null : spendingRoom(result, buffer);
  // A skipped transfer is conditional. Moving a purchase could reinstate it.
  // Only advertise a move that covers every day, with all transfers funded.
  const move = firstMove(scheduled, buffer, extra, extraDate);
  let earlier = -1;
  return result.days.map((day, index) => {
    const opening = index ? result.days[index - 1].balance : result.opening;
    const rows = byDate.get(day.date) ?? [];
    const item = { ...day, opening, rows, skipped:skipped.get(day.date), earlier, later:next[index], room:room?.[index], move };
    if (changed[index]) earlier = index;
    return item;
  });
}

const arrow = right => `<svg class="mf-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${right ? "M9 5l7 7-7 7" : "M15 5l-7 7 7 7"}"/></svg>`;
export function mountInspector(host, { result, buffer, scheduled, extra, extraDate, hasDraft, pick, apply, calendar, day, money, skipIfShort }) {
  if (!document.getElementById("traceStyles")) {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = "/myfinance/inspector.css?v=54";
    sheet.id = "traceStyles";
    document.head.append(sheet);
  }
  const index = traceIndex(result, buffer, scheduled, extra, extraDate);
  const end = day(index.at(-1).date);
  host.innerHTML = `<div class="trace-nav">
    <button type="button" aria-label="Previous day with activity">${arrow(false)}</button>
    <strong></strong>
    <button type="button" aria-label="Next day with activity">${arrow(true)}</button></div>
    <div class="trace-key" aria-hidden="true"><span>Movement</span><span>Change</span><span>Balance</span></div>
    <div class="trace-rows"></div>
    <div class="trace-room"><p></p><button type="button"></button></div>`;
  const [prev, next, action] = host.querySelectorAll("button");
  const jump = (button, at) => {
    button.setAttribute("aria-disabled", at < 0);
    button.onclick = () => { if (at >= 0) pick(at); };
  };
  let current;
  return i => {
    const draft = hasDraft();
    if (i === current && draft === action.disabled) return;
    current = i;
    action.disabled = draft;
    const {date, rows, opening, balance, minimum, skipped, earlier, later, room, move} = index[i];
    jump(prev, earlier);
    jump(next, later);
    host.querySelector("strong").textContent = new Date(date+"T12:00").toLocaleDateString("en-CA",
      {weekday:"short", month:"long",day:"numeric"});
    // All labels come from project()'s fixed set. No descriptions or file contents.
    const low = minimum < balance ? `<span>Low before deposits</span><b class="${minimum < 0 ? "loss" : ""}">${money(minimum)}</b>` : "";
    host.querySelector(".trace-rows").innerHTML = `
      <div><span>Cash at open</span><b class="${opening < 0 ? "loss" : ""}">${money(opening)}</b></div>
      ${rows.map(row => `<div class="trace-entry"><span>${row.label}</span>
        <span class="${row.amount > 0 ? "gain" : ""}"><span class="trace-name">Change </span>${row.amount > 0 ? "+" : ""}${money(row.amount)}</span>
        <b class="${row.balance < 0 ? "loss" : ""}"><span class="trace-name">Balance </span>${money(row.balance)}</b></div>`).join("") || (skipped ? "" : "<small>No cash movements</small>")}
      ${skipped ? `<small>Savings transfer skipped · ${money(skipped.required)} needed, ${money(skipped.available)} available</small>` : ""}
      ${low ? "<div class='trace-min'>"+low+"</div>" : ""}
      <div class="trace-close"><span>Closing cash</span><b class="${balance < 0 ? "loss" : ""}">${money(balance)}</b></div>`;
    const floor = buffer ? money(buffer) + " buffer" : "zero";
    let message;
    if (skipIfShort || !room) {
      message = "The calendar reserves every savings transfer when comparing dates.";
    } else if (move) {
      message = `Move the ${money(extra)} cost from ${day(extraDate)} to ${day(move)} to keep all ${index.length} days at or above ${floor}.`;
    } else if (room.prior) {
      message = `Below ${floor} on ${day(room.prior.date)} already. A later purchase can’t resolve that gap.`;
    } else if (room.floor < buffer) {
      message = `Short by ${money(buffer - room.floor)} on ${day(room.lowDate)}. No room for another purchase before then.`;
    } else {
      message = `<b>${money(room.room)} ${extra ? "more " : ""}available</b> on ${day(date)} while keeping ${floor} through ${end}. The low comes on ${day(room.lowDate)}.`;
    }
    host.querySelector("p").innerHTML = message;
    action.textContent = draft ? "Compare edits first" : move && !skipIfShort ? "Try "+day(move) : extra ? "Reschedule "+money(extra) : "Compare dates";
    action.onclick = () => move && !skipIfShort ? apply(extra, move) : calendar();
  };
}
