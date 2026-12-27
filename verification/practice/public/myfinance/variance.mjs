import { project } from "./cashflow.mjs";
import { kinds } from "./ledger.mjs";
import { pace } from "./plans.mjs";
import { breakdown } from "./review.mjs";

// Keep the last reservation we actually observed, scoped to this tab's
// workspace. A paid bill carries its ID into expenses. Amounts alone never
// identify a match. Dropping a workspace also drops its comparison history.
const snapshots = new WeakMap();
export function matchedBills({ month, months, lastStatement, trial }) {
  const plan = months[month];
  const history = snapshots.get(trial) || new Map();
  if (trial) snapshots.set(trial, history);
  const known = history.get(month) || new Map();
  history.set(month, known);
  if (lastStatement?.month === month) {
    for (const {bill} of lastStatement.linked || []) known.set(bill.id, {...bill});
  }
  for (const bill of plan.bills || []) known.set(bill.id, {...bill});
  const ids = new Set([...(plan.bills || []), ...plan.expenses].map(row => row.id));
  for (const id of known.keys()) if (!ids.has(id)) known.delete(id);
  return plan.expenses.filter(e => known.has(e.id))
    .map(expense => ({bill: known.get(expense.id), expense}));
}

// Every comparison varies one pair on the current ledger, keeping all other
// commitments fixed. Reconstructing the due date is not a monthly snapshot.
export function comparePayment({month, months}, bill, expense) {
  const plan = months[month];
  const open = plan.bills || [];
  const settled = bill.id === expense.id;
  if (!plan.expenses.includes(expense) || !bill.day.startsWith(month + "-") ||
      (settled ? open.some(b => b.id === bill.id) : !open.includes(bill))) {
    throw Error("Choose a bill and payment from the current plan.");
  }
  const unpaid = settled ? [...open, bill] : open;
  const inspect = (expenses, bills) => {
    const current = {...plan, expenses, bills};
    const { available, spent, due, scheduled } = pace(current, month, month + "-01");
    const forecast = plan.flow && project(month, plan.flow, {...months, [month]:current}, 90);
    return { available, spent, reserved: due - scheduled, low: forecast?.low, gap: forecast?.gap };
  };
  return {
    bill, expense, settled,
    cents: expense.amount - bill.amount,
    days: (Date.parse(expense.day) - Date.parse(bill.day)) / 86400000,
    expected: inspect(plan.expenses.filter(e => e.id !== expense.id), unpaid),
    same: inspect(plan.expenses, unpaid.filter(b => b.id !== bill.id)),
    separate: inspect(plan.expenses, unpaid),
  };
}

const phone = {
  month:"2027-05", months:{"2027-05":{
    income:20000, goal:0, limits:[0,0,0,0,8000,0],
    bills:[{id:"phone", kind:4, amount:8000, day:"2027-05-14"}],
    expenses:[{id:"charge", kind:4, amount:8800, day:"2027-05-16"}],
  }}
};
const cad = new Intl.NumberFormat("en-CA",{maximumFractionDigits:2});
const money = n => (n < 0 ? "−" : "") + "C$" + cad.format(Math.abs(n) / 100);
const date = iso => new Date(iso+"T12:00").toLocaleDateString("en-CA",{month:"short",day:"numeric"});
const metric = (title, amount) => `<div><span>${title}</span><b class="${amount < 0 ? "loss" : ""}">${money(amount)}</b></div>`;
const glyph = icon => `<svg class="mf-icon" aria-hidden="true"><use href="#i-${icon}"/></svg>`;
const option = ({kind, day, amount}, i) => new Option(
  `${i+1} · ${kinds[kind]} · ${date(day)} · ${money(amount)}`, String(i));

function movementText(change) {
  const {cents, days} = change;
  const amount = cents ? money(Math.abs(cents)) + (cents < 0 ? " less" : " more") : "Same amount";
  const n = Math.abs(days);
  return amount + " · " + (days ? n + (n === 1 ? " day" : " days") + (days < 0 ? " earlier" : " later") : "on the due date");
}

function impact(expected, current) {
  if (!expected.low) return '<p>Add a cash calendar to compare daily balances.</p>';
  const low = item => money(item.low.balance) + " on " + date(item.low.date);
  const gap = item => item.gap ? date(item.gap.date) : "None";
  return `<div class="vf-impact"><p>90-day low · expected → revised</p><b>${low(expected)} → ${low(current)}</b>
    ${expected.gap || current.gap ? `<p>First shortfall</p><b>${gap(expected)} → ${gap(current)}</b>` : "<p>No shortfall in either forecast.</p>"}</div>`;
}

function compareView(root, change, example) {
  const {bill, expense, settled, expected} = change;
  root.innerHTML = `<div class="vf-compare">
      ${metric("Expected <time>" + date(bill.day) + "</time>", bill.amount)}
      ${metric((example ? "Posted" : "Recorded") + " <time>" + date(expense.day) + "</time>", expense.amount)}
    </div>
    <div class="vf-delta">${movementText(change)}</div>
    <div class="vf-result" role="status"></div>
    ${settled ? "" : `<div class="vf-actions" role="group" aria-label="Compare payment choices">
      <button type="button" data-decision="same" aria-pressed="false">Same bill</button>
      <button type="button" data-decision="separate" aria-pressed="false">Separate purchase</button>
      <button type="button" data-decision="undo" disabled>Undo</button></div>`}`;
  const result = root.querySelector(".vf-result");
  const buttons = root.querySelectorAll("[data-decision]");
  function decide(choice) {
    const same = choice === "same";
    const current = same ? change.same : change.separate;
    const note = settled ? `The payment replaced the reservation. With the original bill, this plan would have ${money(expected.available)} left.` :
      same ? `Matching would release ${money(bill.amount)} from reservations. The payment counts once.` :
      choice === "separate" ? "Keep the bill reserved for a second payment." :
      "The bill stays reserved until you identify the payment.";
    result.innerHTML = `<div class="vf-totals">
      ${example ? metric("Posted balance", phone.months[phone.month].income - current.spent) : metric("Recorded spending", current.spent)}
      ${metric("Unpaid bills", current.reserved)}
      ${metric("Left in the plan", current.available)}
      </div><p>${note}</p>${example ? "" : impact(expected, current)}`;
    for (const button of buttons) {
      if (button.dataset.decision === "undo") button.disabled = !choice;
      else button.setAttribute("aria-pressed", button.dataset.decision === choice);
    }
  }
  const choices = [];
  for (const button of buttons) button.onclick = () => {
    const choice = button.dataset.decision;
    if (choice === "undo") choices.pop();
    else if (choices.at(-1) !== choice) choices.push(choice);
    decide(choices.at(-1) || "");
    if (!choices.length) buttons[0].focus();
  };
  decide(settled ? "same" : "");
}

function categories(root, plan) {
  const rows = breakdown(plan);
  const select = root.querySelector("select");
  for (const [i,kind] of kinds.entries()) select.add(new Option(kind, String(i)));
  const all = key => rows.reduce((sum, row) => sum + row[key], 0);
  select.onchange = () => {
    const row = select.value === "" ? {limit:all("limit"), spent:all("spent"), reserved:all("reserved"), left:all("left")} : rows[select.value];
    root.querySelector(".vf-totals").innerHTML =
      metric("Category limits", row.limit) + metric("Recorded", row.spent) +
      metric("Unpaid bills", row.reserved) + metric("Room in limits", row.left);
  };
  select.onchange();
}

function savedView(root, options, matches) {
  const {month, months} = options;
  const plan = months[month];
  const paidIds = new Set(matches.map(({expense}) => expense.id));
  const bills = plan.bills || [], expenses = plan.expenses.filter(e => !paidIds.has(e.id));
  root.innerHTML = `<div class="vf-scope"><label>Spending<select aria-label="Compare spending by category">
    <option value="">All categories</option></select></label>
    <div class="vf-totals" role="status"></div>
    <p>Limits apply to recorded expenses and unpaid bills. Calendar costs and savings affect the monthly plan separately.</p></div>`;
  categories(root, plan);
  if (matches.length) {
    const group = document.createElement("div");
    group.innerHTML = `<h3>Paid bills this session</h3><label>Original reservation<select name="vfPaid"></select></label>
      <div class="vf-receipt"></div>`;
    const select = group.querySelector("select");
    matches.forEach(({bill},i) => select.add(option(bill, i)));
    select.value = String(matches.length - 1);
    select.onchange = () => {
      const pair = matches[select.value];
      compareView(group.querySelector(".vf-receipt"),comparePayment(options, pair.bill, pair.expense),false);
    };
    select.onchange();
    root.append(group);
  }
  if (!bills.length || !expenses.length) {
    if (!matches.length) {
      const destination = bills.length ? "activity" : "budget";
      const here = root.closest("[data-page]")?.dataset.page === destination;
      const action = bills.length ? "Record an expense" : "Reserve a bill";
      const control = here ? `<button type="button">${action}</button>` : `<a href="#${destination}/${month}">${action}</a>`;
      root.insertAdjacentHTML("beforeend", `<p>Compare payment dates and amounts once you have a bill and an expense.</p><p>${control}</p>`);
      if (here) {
        root.querySelector("button").onclick = () => {
          const field = document.getElementById(bills.length ? "amount" : "billAmount");
          field.closest("details").open = true;
          field.focus();
        };
      }
    }
    return;
  }
  const group = document.createElement("div");
  group.innerHTML = `<h3>Is a bill counted twice?</h3>
    <p>Choose two entries to preview the difference. Your ledger stays unchanged.</p>
    <div class="vf-picks"><label>Unpaid bill<select name="vfBill"><option value="">Choose a bill</option></select></label>
    <label>Recorded expense<select name="vfExpense"><option value="">Choose an expense</option></select></label></div>
    <div class="vf-preview"></div>`;
  const [due, paid] = group.querySelectorAll("select");
  bills.forEach((b,i) => due.add(option(b, i)));
  expenses.forEach((e,i) => paid.add(option(e, i)));
  const preview = group.querySelector(".vf-preview");
  due.onchange = paid.onchange = () => {
    preview.replaceChildren();
    if (due.value !== "" && paid.value !== "") {
      compareView(preview,comparePayment(options, bills[due.value], expenses[paid.value]),false);
    }
  };
  root.append(group);
}

export function mountVariance(host, options) {
  if (!document.getElementById("varianceStyles")) {
    const style = document.createElement("link");
    style.id = "varianceStyles";
    style.rel = "stylesheet";
    style.href = "/myfinance/variance.css?v=50";
    document.head.append(style);
  }
  const example = !options;
  const matches = example ? [] : matchedBills(options);
  const hint = example ? "Try a phone bill" : matches.length ? "Review paid bills" : "Compare spending";
  host.innerHTML = `<details class="vf"><summary><span>${glyph("chart-no-axes-combined")} Forecast vs actual</span>
    <span>${hint}</span></summary><div class="vf-body"></div></details>`;
  const details = host.querySelector("details"), root = host.querySelector(".vf-body");
  details.ontoggle = () => {
    if (!details.open || root.hasChildNodes()) return;
    if (!example) return savedView(root, options, matches);
    root.innerHTML = `<h3>Did the phone bill clear?</h3>
      <p>In this separate example, you start with C$200. Is the C$88 charge your bill or a different purchase?</p>
      <div class="vf-preview"></div>`;
    const plan = phone.months[phone.month];
    compareView(root.querySelector(".vf-preview"), comparePayment(phone, plan.bills[0], plan.expenses[0]),true);
  };
}
