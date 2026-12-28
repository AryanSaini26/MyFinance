import { cashKeys, project, dateAt } from "./cashflow.mjs";
import { installImport, wireEntry, categoryBars } from "./workspace.mjs";
import { planTools } from "./plans.mjs";
export { installImport, planTools, wireEntry, categoryBars };
export { monthRows } from "./review.mjs";

const input = (key, label, c, min = "0", max = "10000000", step = ".01") =>
  `<label>${label}<input name="${key}" id="cf-${key}" type="number" inputmode="decimal" required min="${min}" max="${max}" step="${step}" value="${cashKeys.includes(key) ? c[key] / 100 : c[key]}"></label>`;
const amount = (key, label, c) => input(key, label, c);
export function flowEditor(
  root,
  { month, plan, state, commit, ask, change, other },
) {
  const end = dateAt(month + "-01", 89);
  const base = plan.flow || {
    opening: 0,
    payday: month + "-01",
    pay: plan.income,
    every: 30,
    rent: 0,
    rentDay: 1,
    weekly: 0,
    moving: 0,
    transfer: 0,
    saveDay: 28,
    saved: 0,
    target: 0,
  };
  root.innerHTML = `<details class="dates-editor" id="editFlow" ${location.hash.endsWith("/schedule") ? "open" : ""}>
    <summary>${plan.flow ? "Edit cash calendar" : "Add paydays & cash calendar"}</summary>
    <p>Start with cash on the first of this month, before payments. Use practice amounts in CAD. The forecast uses only dated payments. Extra costs below also reduce monthly room. A transfer counts towards your savings target.</p>
    <form id="flowForm"><div class="cf-fields">
    ${input("opening", "Opening cash", base, "-10000000")}
    <label>First payday<input required type="date" name="payday" id="cf-payday" value="${base.payday}" min="${month}-01" max="${end}"></label>
    ${amount("pay", "Net pay per deposit", base)}
    <label>Pay frequency<select name="every" id="cf-every">${[
      [7, "Weekly"],
      [14, "Every 2 weeks"],
      [30, "Monthly"],
      [0, "Just once"],
    ]
      .map(
        ([k, s]) =>
          `<option value="${k}" ${k === base.every ? "selected" : ""}>${s}</option>`,
      )
      .join("")}</select></label></div>
    <h3>Additional costs</h3><p>Reserved bills and recorded expenses are already included. Leave rent or weekly spending at zero if recorded elsewhere. Weekly costs start on day one.</p>
    <div class="cf-fields">${amount("rent", "Monthly rent", base)}${input("rentDay", "Rent day", base, "1", "31", "1")}
    ${amount("weekly", "Weekly spending", base)}${amount("moving", "Move-in costs", base)}</div>
    <h3>Savings goal</h3><p>Only scheduled transfers reduce your forecast. A day beyond the end of the month uses the last day instead.</p>
    <div class="cf-fields">${amount("saved", "Already saved", base)}${amount("target", "Goal amount", base)}${amount("transfer", "Monthly transfer", base)}${input("saveDay", "Transfer day", base, "1", "31", "1")}</div>
    <div class="line"><button class="primary" data-write>Save calendar</button><button type="button" id="cf-cancel">Cancel</button>${plan.flow ? '<button id="cf-remove" data-write type="button">Delete calendar</button>' : ""}</div>
    <p role="status" id="cf-error"></p></form></details>`;
  const form = root.querySelector("form"),
    field = (k) => form.elements.namedItem(k);
  form.oninput = () => change("calendar", true);
  root.querySelector("#cf-cancel").onclick = () => {
    form.reset();
    change("calendar", false);
    root.firstElementChild.open = false;
  };
  if (plan.flow)
    root.querySelector("#cf-remove").onclick = () =>
      !other("calendar") &&
      ask(
        "Delete cash calendar?",
        "Your budget, expenses and bills will stay in this month.",
        "Delete calendar",
        () =>
          commit({ type: "schedule", month, flow: null }, "Calendar removed."),
      );
  form.onsubmit = (e) => {
    e.preventDefault();
    if (other("calendar")) return;
    try {
      const flow = {
        payday: field("payday").value,
        every: Number(field("every").value),
        rentDay: +field("rentDay").value,
        saveDay: +field("saveDay").value,
      };
      for (const key of cashKeys)
        flow[key] = Math.round(field(key).valueAsNumber * 100);
      project(month, flow, state.months);
      commit(
        { type: "schedule", month, flow },
        "Cash calendar saved. Review the lowest balance below.",
      );
    } catch (e) {
      root.querySelector("#cf-error").textContent = e.message;
    }
  };
  if (root.firstElementChild.open) root.scrollIntoView({ block: "start" });
}
