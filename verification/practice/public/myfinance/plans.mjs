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
    due = bills.reduce((n, e) => n + e.amount, 0);
  const available = plan.income - plan.goal - spent - due;
  return {
    available,
    due,
    perDay: left ? Math.floor(Math.max(0, available) / left) : null,
    left,
    days,
    spent,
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
  const { available, due, perDay, left, spent } = pace(plan, month, today),
    bills = [...(plan.bills || [])].sort((a, b) => a.day.localeCompare(b.day));
  const prior = old ? pace(old, previous, today).spent : null;
  box.innerHTML =
    '<div class="runway"><div><span>' +
    (left ? "Daily spending room" : "End of month") +
    "</span><strong>" +
    money(perDay ?? available) +
    "</strong><span>" +
    (left ? left + " days left" : "After planned savings") +
    "</span></div><div><span>Upcoming bills</span><strong>" +
    money(due) +
    "</strong><span>" +
    bills.length +
    " unpaid</span></div><div><span>" +
    (available < 0 ? "Savings shortfall" : "After bills & target") +
    "</span><strong>" +
    money(Math.abs(available)) +
    "</strong><span>" +
    (available < 0
      ? "Reduce spending or revise the plan"
      : "Available this month") +
    "</span></div></div>" +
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
          '</span><div class="line"><button data-write data-pay="' +
          b.id +
          '">Pay</button><button data-write data-del="' +
          b.id +
          '">Remove</button></div></div>',
      )
      .join("") +
    '<form id="billForm"><label>Category<select id="billKind" name="billKind">' +
    kinds.map((k) => "<option>" + k + "</option>").join("") +
    '</select></label><label>Due date<input type="date" required name="due" id="due" value="' +
    (month === today.slice(0, 7) ? today : month + "-01") +
    '"></label><label>Amount · CAD<input id="billAmount" name="billAmount" inputmode="decimal" type="number" min=".01" max="10000000" step=".01" required placeholder="85.00…"></label><button data-write>Reserve bill</button></form></details>' +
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
        "Saving this bill will replace unfinished plan or expense changes.",
        "Continue",
        () => commit(a, msg),
      );
    } else commit(a, msg);
  };
  $("billForm").onsubmit = (e) => {
    e.preventDefault();
    save(
      {
        type: "bill",
        month,
        id: crypto.randomUUID(),
        kind: $("billKind").selectedIndex,
        day: $("due").value,
        amount: Math.round($("billAmount").valueAsNumber * 100),
      },
      "Bill reserved.",
    );
  };
  for (const b of box.querySelectorAll("[data-pay]"))
    b.onclick = () =>
      ask(
        "Mark bill paid?",
        "Move the bill to expenses for its due date. This records a practice payment only.",
        "Mark paid",
        () =>
          save(
            { type: "pay", id: b.dataset.pay, month },
            "Bill recorded as paid.",
          ),
      );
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
