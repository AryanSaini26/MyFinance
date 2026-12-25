import { dateAt, dayOK, project } from "./cashflow.mjs";

const wire = "USD transfer";
export const may = {
  start: "2027-05-03", opening: 105000,
  events: [
    { date: "2027-05-04", label: wire, amount: 134000 },
    { date: "2027-05-05", label: "Rent", amount: -130000 },
    { date: "2027-05-07", label: "Card payment", amount: -20000 },
  ],
};

// Copy only dated cash movements. A paid bill has already become an expense.
export function snapshot(month, plan, months = { [month]: plan }) {
  const { events } = project(month, plan.flow, months, 90);
  return { start: month + "-01", opening: plan.flow.opening,
    events: events.map(({ date, label, amount }) => ({ date, label, amount })) };
}

function settle(date, delay, holiday) {
  while (delay > 0) {
    date = dateAt(date, 1);
    if (date !== holiday && new Date(date).getUTCDay() % 6) delay--;
  }
  return date;
}

// Integer CAD cents. The hypothetical transfer converts US$1,000 at a rate
// in Canadian cents per dollar, then takes a C$10 fee. Posted cash is fixed.
export function scenario(base, { delay = 0, holiday = "", rate = 135, cut = false,
  rent = false, extra = 0, when = base.start, buffer = 10000, skipIfShort = false } = {}) {
  const { start, opening } = base, end = dateAt(start, 89);
  if (!Number.isInteger(delay) || delay < 0 || delay > 31 ||
      ![130, 135, 140].includes(rate) || (holiday && !dayOK(holiday)) ||
      ![buffer, extra].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1e9) ||
      (extra && (!dayOK(when) || when < start || when > end)))
    throw Error("Check the dates and amounts for these 90 days.");
  const events = base.events.map(({ date, label, amount }) => {
    if (label === wire || label === "Paycheque") {
      date = settle(date, delay, holiday);
      if (label === wire) amount = 1000 * rate - 1000;
      else if (cut) amount = Math.floor((amount * 4 + 2) / 5);
    }
    if (rent && label === "Rent") amount -= 25000;
    return { date, label, amount };
  });
  if (extra) events.push({ date: when, amount: -extra, label: "Unexpected expense" });
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.amount >= 0) - (b.amount >= 0));
  const days = [];
  let balance = opening, low = opening, first = opening < 0 ? start : null, below = 0, index = 0;
  for (let i = 0; i < 90; i++) {
    const date = dateAt(start, i), entries = [];
    let minimum = balance;
    while (events[index]?.date === date) {
      const e = events[index++];
      if (skipIfShort && e.label === "Savings transfer" && balance + e.amount < 0) continue;
      balance += e.amount;
      entries.push({ ...e, balance });
      minimum = Math.min(minimum, balance);
    }
    if (minimum < 0 && !first) first = date;
    if (minimum < buffer) below++;
    low = Math.min(low, minimum);
    days.push({ date, minimum, balance, entries });
  }
  return { days, low, first, below, balance };
}

const cad = new Intl.NumberFormat("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = n => (n < 0 ? "−" : "") + "C$" + cad.format(Math.abs(n) / 100).replace(/\.00$/, "");
const day = date => new Date(date).toLocaleDateString("en-CA", { timeZone: "UTC", month: "short", day: "numeric" });
function amount(field) {
  const [dollars, fraction = ""] = field.value.split(".");
  if (!/^\d*$/.test(dollars) || !/^\d{0,2}$/.test(fraction)) throw Error("Enter dollars and cents.");
  return Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
}

function readPin(key) {
  try {
    const p = JSON.parse(sessionStorage.getItem(key));
    const cents = n => Number.isSafeInteger(n) && Math.abs(n) <= 1e9;
    if (p && dayOK(p.start) && cents(p.opening) && Array.isArray(p.events) &&
        p.events.length <= 1600 && p.events.every(e => dayOK(e.date) && e.date >= p.start &&
          e.date <= dateAt(p.start, 89) && cents(e.amount) &&
          typeof e.label === "string" && /^[A-Za-z -]{1,40}$/.test(e.label))) return p;
  } catch { /* Storage can be unavailable. The calendar still works. */ }
}

export function mountScenario(element, month, plan, months, guest = false) {
  const key = "myfinance.baseline.v1." + month;
  const sources = { may, calendar: plan?.flow && snapshot(month, plan, months), saved: guest && readPin(key) };
  element.innerHTML = `<details id="scenario" class="dates-editor"><summary>Compare 90 days of cash flow</summary>
    <p>Try changes together without editing your budget. Save the original schedule ${guest ? "in this tab" : "until you leave this view"}. ${sources.calendar ? "" : "Add paydays to compare your own calendar."}</p>
    <form id="scenarioForm">
      <div class="cf-fields">
        <label>Baseline<select name="source"><option value="may">May 2027 example</option><option value="calendar">My cash calendar</option><option value="saved">Saved baseline</option></select></label>
        <label>Minimum · CAD<input type="number" required min="0" max="10000000" step="0.01" inputmode="decimal" name="buffer" value="100"></label>
        <label>Income delay<select name="delay"><option value="0">On time</option><option value="2">2 business days</option><option value="5">5 business days</option></select></label>
        <label>Skip a holiday<input type="date" name="holiday"></label>
        <label id="scenarioRate">CAD per US$1<select name="rate"><option value="135">1.35</option><option value="130">1.30</option><option value="140">1.40</option></select></label>
        <label id="scenarioPay">Net pay<select name="cut"><option value="">As planned</option><option value="cut">20% less</option></select></label>
        <label>Scheduled rent<select name="rent"><option value="">As planned</option><option value="raise">C$250 more</option></select></label>
        <label id="scenarioFunding">Savings transfers<select name="funding"><option value="planned">As scheduled</option><option value="skip">Skip if short</option></select></label>
        <label>Extra cost · CAD<input type="number" min="0" max="10000000" step="0.01" inputmode="decimal" name="extra" value="0"></label>
        <label>Cost date<input type="date" name="when" required></label>
      </div>
      <div class="line"><button class="primary">Compare</button><button type="button" id="saveBaseline">Save baseline</button><button type="button" id="clearBaseline">Clear baseline</button></div>
      <p role="status"></p>
    </form>
    <div id="scenarioResult" aria-live="polite"></div>
  </details>`;
  const find = s => element.querySelector(s), form = find("form"), f = form.elements;
  const result = find("#scenarioResult"), notice = find('[role="status"]');
  const save = find("#saveBaseline"), clear = find("#clearBaseline");
  const current = () => sources[f.source.value];
  f.source.options[1].disabled = !sources.calendar;

  function select(value) {
    f.source.options[2].disabled = clear.hidden = !sources.saved;
    f.source.value = value;
    save.hidden = !!sources.saved;
    const base = current(), fx = base.events.some(e => e.label === wire);
    find("#scenarioRate").hidden = !fx;
    find("#scenarioPay").hidden = fx;
    find("#scenarioFunding").hidden = !base.events.some(e => e.label === "Savings transfer");
    f.funding.value = "planned";
    f.rent.disabled = !base.events.some(e => e.label === "Rent");
    f.delay.disabled = !base.events.some(e => [wire, "Paycheque"].includes(e.label));
    f.when.min = f.when.value = base.start;
    f.when.max = dateAt(base.start, 89);
    f.delay.value = fx ? "2" : "0";
    f.rate.value = "135";
    f.extra.value = "0";
    f.cut.value = f.rent.value = f.holiday.value = "";
    render();
  }

  function render() {
    result.replaceChildren();
    if (!form.checkValidity()) return;
    try {
      const base = current(), buffer = amount(f.buffer), rate = +f.rate.value;
      const a = scenario(base, { buffer });
      const settings = { buffer, rate, cut: !!f.cut.value, rent: !!f.rent.value, extra: amount(f.extra),
        when: f.when.value, holiday: f.holiday.value, delay: +f.delay.value, skipIfShort: f.funding.value === "skip" };
      const b = scenario(base, settings);
      const first = b.days.find(d => d.minimum === b.low);
      const lowEvent = first.entries.find(e => e.balance === b.low)?.label ?? "Opening cash";
      const saving = e => e.label === "Savings transfer";
      const transfers = b.days.flatMap(d => d.entries.filter(saving));
      const skipped = base.events.filter(saving).length - transfers.length;
      const funding = skipped ? "Skipped " + skipped + " savings transfer" + (skipped === 1 ? "" : "s") + " for insufficient cash." :
        transfers.some(e => e.balance < 0) ? "At least one savings transfer needs funding. Try “Skip if short”." : "";
      const transfer = base.events.find(e => e.label === wire);
      const summary = (label, key, format = money) => `<div><span>${label}</span><strong>${format(b[key])}</strong><span>Base ${format(a[key])}</span></div>`;
      const focus = `${lowEvent} · low of ${money(first.minimum)} on ${day(first.date)} · close ${money(first.balance)}`;
      const explain = transfer ? `US$1,000 at a fictional ${(rate / 100).toFixed(2)} CAD per USD, less a C$10 fee. ${money(1000 * rate - 1000)} arrives ${day(settle(transfer.date, settings.delay, settings.holiday))}${settings.delay ? " instead of May 4" : ""}.` : "Uses dated bills, expenses and your cash calendar. A rent increase applies only to scheduled rent.";
      const friday = a.days[4].balance === b.days[4].balance ? `Both schedules end May 7 at ${money(b.days[4].balance)}.` : `May 7 close ${money(b.days[4].balance)} · Base ${money(a.days[4].balance)}.`;
      result.innerHTML = `<p>${day(base.start)} – ${day(f.when.max)} · Opening cash ${money(base.opening)}</p>
        <div class="cf-summary">${summary("Lowest", "low")}${summary("Closing", "balance")}${summary("Days below", "below", String)}${summary("First shortfall", "first", value => value ? day(value) : "None")}</div>
        <details class="thesis"><summary>${focus} · See entries</summary><div id="scenarioEvents"></div><p>${explain}</p></details>
        ${funding ? "<p>" + funding + "</p>" : ""}
        <p>${transfer ? friday : ""} ${b.low < buffer ? `Add ${money(buffer - b.low)} at the start to keep at least ${money(buffer)} throughout.` : `Cash stays at or above ${money(buffer)}.`} Days below include the opening balance. Payments clear before deposits. Delays skip weekends and the holiday you choose.</p>
        <label>Inspect a day<input type="date" min="${base.start}" max="${f.when.max}" value="${first.date}"></label>
        <div id="scenarioDay"></div>`;
      const inspect = find("#scenarioResult input");
      const rows = d => d.entries.map(e => `<div class="cash-row"><span>${day(d.date)}</span><b>${e.label} · ${money(e.amount)}</b><strong>${money(e.balance)}</strong></div>`).join("") || "<p>No entries.</p>";
      find("#scenarioEvents").innerHTML = rows(first);
      inspect.onchange = () => {
        const i = b.days.findIndex(d => d.date === inspect.value), d = b.days[i];
        find("#scenarioDay").innerHTML = d ? `<p>Low ${money(d.minimum)} · Close ${money(d.balance)} · Base close ${money(a.days[i].balance)}</p>` + rows(d) : "";
      };
      inspect.onchange();
    } catch (error) { result.textContent = error.message; }
  }

  form.onsubmit = event => { event.preventDefault(); render(); };
  form.onchange = event => {
    notice.textContent = "";
    if (event.target === f.source) select(f.source.value);
    else render();
  };
  function pin(value) {
    try {
      if (guest) {
        if (value) sessionStorage.setItem(key, JSON.stringify(value));
        else sessionStorage.removeItem(key);
      }
      sources.saved = value;
      select(value ? "saved" : sources.calendar ? "calendar" : "may");
      notice.textContent = value ? "Original baseline saved." : "Baseline cleared.";
    } catch { notice.textContent = "Tab storage is unavailable. No changes made."; }
  }
  save.onclick = () => pin(current());
  clear.onclick = () => pin(null);
  select(sources.saved ? "saved" : sources.calendar ? "calendar" : "may");
}
