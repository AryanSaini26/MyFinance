import { example, forecast, validate } from "./model.mjs";
// Keep the controls, and let the enclosing workspace supply the product header.
if (new URLSearchParams(location.search).get("embedded") === "1") {
  document.documentElement.classList.add("embedded");
  document.querySelector(".actions").append(document.getElementById("share"));
}
const $ = (id) => document.getElementById(id);
const currency = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const dates = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});
const money = (cents) => currency.format(cents / 100);
const short = (date) => dates.format(new Date(date));
let delay = 0,
  saved = JSON.stringify(example);
const dirty = () => saved !== JSON.stringify(values());
const leave = (e) => {
  e.preventDefault();
  e.returnValue = true;
};
const labels = {
  cash: "Starting cash",
  moving: "Move-in costs",
  rent: "Monthly rent",
  weekly: "Weekly spending",
  start: "Start date",
  first: "First payday",
  pay: "Net pay per cheque",
  period: "Pay frequency",
};
const values = () =>
  Object.fromEntries(Object.keys(example).map((k) => [k, $(k).value]));
for (const [key, label] of Object.entries(labels)) {
  const type = ["first", "start"].includes(key) ? "date" : "text";
  const tag = key === "period" ? "select" : "input";
  const node = document.createElement(tag);
  if (tag === "input") {
    node.type = type;
    if (type === "text") {
      node.inputMode = "decimal";
      node.maxLength = 9;
    }
  } else
    node.append(new Option("Weekly", "7"), new Option("Every 2 weeks", "14"));
  node.id = node.name = key;
  node.autocomplete = "off";
  node.setAttribute("aria-describedby", "error");
  const field = document.createElement("label");
  field.append(label, node);
  $("fieldsBody").append(field);
  node.addEventListener("input", () => {
    render();
    count("edit");
  });
}
// The public portfolio counts actions only. No amounts, dates, session IDs or URL parameters.
const seen = new Set();
function count(event) {
  if (
    location.hostname !== "aryansaini.dev" ||
    navigator.doNotTrack === "1" ||
    navigator.globalPrivacyControl ||
    seen.has(event)
  )
    return;
  seen.add(event);
  fetch("/count/payday_" + event, {
    method: "POST",
    headers: { "X-Site-Count": "1" },
    credentials: "omit",
    referrerPolicy: "origin",
    keepalive: true,
  }).catch(() => {});
}
function draw({ days, events, low }, start) {
  const high = Math.max(start, 100, ...days.map((x) => x.balance));
  const min = Math.min(0, low.balance);
  const y = (n) => 12 + (150 * (high - n)) / (high - min);
  const x = (i) => 6 + (584 * i) / 56;
  let curve = "M6 " + y(start);
  let marker = 6;
  for (const e of events) {
    const pos = x(
      (Date.parse(e.date) - Date.parse(days[0].date)) / 86400000 + 0.5,
    );
    if (e === low) marker = pos;
    curve += "H" + pos + "V" + y(e.balance);
  }
  curve += "H590";
  $("chart").setAttribute(
    "aria-label",
    "Balance projection. Lowest " +
      money(low.balance) +
      " on " +
      short(low.date) +
      ". See the table for all changes.",
  );
  $("chart").innerHTML =
    '<defs><linearGradient id="fade" x2="0" y2="1"><stop stop-color="var(--mint)" stop-opacity=".22"/><stop offset="1" stop-color="var(--mint)" stop-opacity=".01"/></linearGradient></defs>' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8]
      .map((n) => '<path stroke="var(--edge)" d="M' + x(n * 7) + ' 8 V164"/>')
      .join("") +
    '<path fill="url(#fade)" d="' +
    curve +
    ' V164 H6 Z"/><path stroke="var(--mute)" stroke-dasharray="5 6" d="M6 ' +
    y(0) +
    'H590"/>' +
    '<path fill="none" stroke="var(--mint)" stroke-width="3" stroke-linejoin="round" d="' +
    curve +
    '"/>' +
    '<circle cx="' +
    marker +
    '" cy="' +
    y(low.balance) +
    '" r="6" stroke="var(--surface)" stroke-width="2" fill="' +
    (low.balance < 0 ? "var(--loss)" : "var(--ink)") +
    '"/>' +
    [0, 14, 28, 42, 55]
      .map(
        (i, n) =>
          '<text x="' +
          x(n * 14) +
          '" y="197" text-anchor="' +
          (n === 0 ? "start" : n === 4 ? "end" : "middle") +
          '" fill="var(--mute)" font-size="19">' +
          short(days[i].date) +
          "</text>",
      )
      .join("");
}
function render() {
  const v = values(),
    error = validate(v);
  const bad = Object.keys(error)[0];
  for (const k of Object.keys(example))
    $(k).setAttribute("aria-invalid", String(k === bad));
  $("notice").textContent = "";
  $("error").textContent = bad ? labels[bad] + " — " + error[bad] : "";
  $("view").hidden = $("save").disabled = !!bad;
  window.removeEventListener("beforeunload", leave);
  if (dirty()) window.addEventListener("beforeunload", leave);
  $("normal").setAttribute("aria-pressed", String(!delay));
  $("late").setAttribute("aria-pressed", String(!!delay));
  if (bad) {
    $("status").textContent =
      "Check " + labels[bad].toLowerCase() + " to update the forecast.";
    return;
  }
  const r = forecast(v, delay),
    other = forecast(v, 7 - delay);
  const { low, events, expenses, balance, income, gap } = r;
  const diff = other.low.balance - low.balance;
  const text =
    diff === 0
      ? "The timing change leaves your lowest balance unchanged."
      : (delay ? "On-time pay" : "A 7-day delay") +
        " would " +
        (diff > 0 ? "raise" : "lower") +
        " your low point by " +
        money(Math.abs(diff)) +
        ".";
  $("status").innerHTML =
    '<p class="kicker">' +
    (gap ? "Extra cash needed" : "Lowest balance") +
    '</p><strong class="' +
    (gap ? "warn" : "") +
    '">' +
    money(gap || low.balance) +
    "</strong><p>" +
    short(low.date) +
    " · " +
    low.reason +
    (gap ? " takes you to " + money(low.balance) : "") +
    ". " +
    text +
    "</p>";
  const initial = Math.round(Number(v.cash) * 100);
  draw(r, initial);
  $("totals").innerHTML = [
    ["Pay", income],
    ["Costs", expenses],
    ["Ending cash", balance],
  ]
    .map(([k, n]) => "<div>" + k + "<b>" + money(n) + "</b></div>")
    .join("");
  $("rows").innerHTML = [
    { date: v.start, reason: "Starting cash", amount: 0, balance: initial },
    ...events,
  ]
    .map(
      (e) =>
        "<tr><td>" +
        short(e.date) +
        "</td><td>" +
        e.reason +
        "</td><td>" +
        (e.amount ? money(e.amount) : "—") +
        '</td><td class="' +
        (e.balance < 0 ? "warn" : "") +
        '">' +
        money(e.balance) +
        "</td></tr>",
    )
    .join("");
}
function apply(v) {
  for (const k of Object.keys(example)) $(k).value = v[k];
  saved = JSON.stringify(values());
  delay = 0;
  render();
}
apply(example);
count("open");
$("normal").onclick = () => {
  delay = 0;
  render();
};
$("late").onclick = () => {
  delay = 7;
  render();
  count("delay");
};
$("reset").onclick = () => {
  if (!dirty() || confirm("Discard your edits and restore the example?"))
    apply(example);
};
$("save").onclick = () => {
  const inputs = values();
  if (Object.keys(validate(inputs)).length) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify({ format: "myfinance-payday-1", inputs })], {
      type: "application/json",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "myfinance-payday.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  saved = JSON.stringify(inputs);
  render();
  count("save");
  $("notice").textContent =
    "Download requested. Check your downloads for the plan file.";
};
$("load").onclick = () => $("upload").click();
$("upload").onchange = async () => {
  const file = $("upload").files[0];
  $("upload").value = "";
  if (!file) return;
  try {
    if (file.size > 4096) throw Error();
    const { format, inputs } = JSON.parse(await file.text());
    if (format !== "myfinance-payday-1" || Object.keys(validate(inputs)).length)
      throw Error();
    if (dirty() && !confirm("Replace your unsaved inputs with this plan?"))
      return;
    apply(inputs);
    count("restore");
    $("notice").textContent = "Inputs restored. Showing on-time pay.";
  } catch {
    $("notice").textContent =
      "Couldn’t open this file. Choose a JSON plan downloaded here. Your inputs are unchanged.";
  }
};
$("share").onclick = async () => {
  const url = "https://aryansaini.dev/payday/";
  try {
    await navigator.clipboard.writeText(url);
    $("notice").textContent = "Copied the example link without your numbers.";
  } catch {
    $("notice").textContent =
      "Copy the example link without your numbers — " + url;
  }
};
$("feedback").onclick = () => count("feedback");
