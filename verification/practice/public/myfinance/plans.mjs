import { kinds } from "./ledger.mjs";
const $ = (k) => document.getElementById(k);
export function pace(plan, m, today) {
  const days = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
  const left =
    m === today.slice(0, 7)
      ? days - Number(today.slice(-2)) + 1
      : m > today.slice(0, 7)
        ? days
        : 0;
  const spent = plan.expenses.reduce((n, e) => n + e.amount, 0);
  const bills = plan.bills || [],
    c = plan.flow;
  const scheduled = c ? c.rent + c.moving + Math.ceil(days / 7) * c.weekly : 0;
  const due = bills.reduce((n, e) => n + e.amount, 0) + scheduled;
  // A scheduled savings transfer funds (rather than duplicates) the target.
  const savings = Math.max(plan.goal, c?.transfer || 0);
  const available = plan.income - savings - spent - due;
  return {
    available,
    savings,
    scheduled,
    due,
    perDay: left ? Math.floor(Math.max(0, available) / left) : null,
    left,
    days,
    spent,
  };
}
export function addVariance(anchor, options) {
  const host = document.createElement("div");
  host.id = "variance";
  // Render the whole closed row now. Inserting it after a network request
  // can move a payment control between pointerdown and pointerup.
  const hint = !options ? "Try a phone bill" :
    options.months[options.month].expenses.some(e => e.reservation) ? "Review paid bills" : "Compare spending";
  host.innerHTML = `<details class="vf"><summary><span><svg class="mf-icon" aria-hidden="true"><use href="#i-chart-no-axes-combined"/></svg> Forecast vs actual</span>
    <span>${hint}</span></summary><div class="vf-body"></div></details>`;
  anchor.after(host);
  const details = host.querySelector("details"), root = host.querySelector(".vf-body");
  details.ontoggle = async () => {
    if (!details.open || root.hasChildNodes()) return;
    root.textContent = "Loading comparison…";
    try {
      const { mountVariance } = await import("./variance.mjs");
      if (host.isConnected) mountVariance(root, options);
    } catch {
      root.textContent = "Forecast comparison unavailable. Your plan is unchanged.";
    }
  };
}
export function planTools(state, month, today, { commit, ask, money, dirty }) {
  const plan = state.months[month],
    d = new Date(month + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - 1);
  const previous = d.toISOString().slice(0, 7),
    old = state.months[previous],
    box = $("planTools");
  if (!plan) {
    if (old) {
      box.innerHTML =
        '<button id="carry">Use ' +
        previous +
        ' plan</button><p class="caption">Copies income, target and limits. Payments stay in the original month.</p>';
      $("carry").onclick = () => {
        const copy = () => {
          for (const [key, n] of Object.entries({
            income: old.income,
            goal: old.goal,
            ...Object.fromEntries(old.limits.map((v, i) => ["cap" + i, v])),
          }))
            $(key).value = (n / 100).toFixed(2);
          $("plan").oninput();
        };
        if (dirty())
          ask(
            "Replace draft?",
            "Copy the previous month’s targets into the form.",
            "Copy targets",
            copy,
          );
        else copy();
      };
    }
    return;
  }
  addVariance($("panel").querySelector(".balance-card"), {month, months:state.months});
  const bills = [...(plan.bills || [])].sort((a, b) =>
    a.day.localeCompare(b.day),
  );
  const prior = old ? pace(old, previous, today).spent : null;
  const spent = pace(plan, month, today).spent;
  box.innerHTML =
    '<details id="dueList" ' +
    (bills.length ? "open" : "") +
    "><summary>Plan bills &amp; due dates</summary><p>Reserve a bill until you mark it paid. Payment moves the amount into category spending once. Daily room divides the remaining plan across the days left.</p>" +
    bills
      .map(
        (b) =>
          '<div class="row"><b>' +
          kinds[b.kind] +
          "</b><span>" +
          (b.day < today ? "Overdue · " : "") +
          b.day +
          "</span><span>" +
          money(b.amount) +
          '</span><div class="line"><button data-adjust="bill" data-entry="' +
          b.id +
          '">Edit</button><button data-write data-pay="' +
          b.id +
          '">Mark paid</button><button data-write data-del="' +
          b.id +
          '">Remove</button></div></div>',
      )
      .join("") +
    '<form id="billForm"><label>Category<select id="billKind" name="billKind">' +
    kinds.map((k) => "<option>" + k + "</option>").join("") +
    '</select></label><label>Due date<input type="date" required name="due" id="due" value="' +
    (month === today.slice(0, 7) ? today : month + "-01") +
    '"></label><label>Amount · CAD<input id="billAmount" name="billAmount" inputmode="decimal" type="number" min=".01" max="10000000" step=".01" required placeholder="85.00"></label><button data-write>Reserve bill</button></form></details>' +
    (old
      ? '<p class="caption">Spending so far ' +
        money(spent) +
        " · Previous full plan’s recorded spending " +
        money(prior) +
        "</p>"
      : "");
  const save = (a, msg) => {
    if (dirty()) {
      ask(
        "Discard current edits?",
        "Saving this bill will replace other unfinished edits.",
        "Continue",
        () => commit(a, msg),
      );
    } else commit(a, msg);
  };
  for (const b of box.querySelectorAll("[data-pay]"))
    b.onclick = () => {
      const date = document.createElement("input");
      date.type = "date";
      date.name = "paymentDate";
      date.required = true;
      date.value = bills.find((x) => x.id === b.dataset.pay).day;
      ask(
        "Mark bill paid?",
        "Choose the actual payment date. A different month needs a saved plan. This is a practice payment.",
        "Mark paid",
        () =>
          save(
            { type: "pay", id: b.dataset.pay, month, paidOn: date.value },
            "Bill recorded as paid.",
          ),
      );
      const label = document.createElement("label");
      label.textContent = "Payment date";
      label.append(date);
      $("gis").append(label);
    };
  for (const b of box.querySelectorAll("[data-del]"))
    b.onclick = () =>
      ask(
        "Remove planned bill?",
        "This releases the amount from your monthly plan.",
        "Remove bill",
        () =>
          save({ type: "unbill", id: b.dataset.del, month }, "Bill removed."),
      );
}
