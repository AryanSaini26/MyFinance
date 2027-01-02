import { statementView } from "./reconcile.mjs";
import { example, sampleMonth } from "./cashflow.mjs";

// Only the already public fixtures are mounted. No session, file or write API
// is passed to a renderer. This module holds counters, never an answer log.
const tasks = [
  {
    id: "timing",
    title: "A later payday",
    prompt: "Set payday to one week late and leave it selected. What’s the lowest balance in the next 30 days, and when is it first reached?",
    answers: ["C$130 on May 8", "−C$15 on May 15", "C$15 on May 21"],
    correct: 1,
    detail: "With pay a week late, weekly spending brings cash to −C$15 on May 15.",
  },
  {
    id: "split",
    title: "Grocery purchases",
    prompt: "How do the May 7 purchases in the statement compare with those in the ledger?",
    answers: ["Both the individual amounts and totals match", "The totals differ", "Only the totals match"],
    correct: 2,
    detail: "C$5 and C$20 add up to the same C$25 as two C$12.50 purchases. The individual amounts differ.",
  },
  {
    id: "complete",
    title: "A statement check",
    prompt: "Check these two files. What can you conclude about their posted entries?",
    answers: ["Dates, amounts and counts match", "A transfer appears in only one file", "The number of purchases differs"],
    correct: 0,
    detail: "The matching statement and its ledger agree on every posted date, amount and count.",
  },
];

const ratings = ["Very difficult", "Difficult", "Neither difficult nor easy", "Easy", "Very easy"];
const empty = () => ({ correct: 0, incorrect: 0, unsure: 0, skipped: 0 });

// An unverified session is never evidence that a unique person participated.
// Construct an allowlist rather than serializing the component's state.
export function studySummary(tally, ease, automated) {
  const { correct, incorrect, unsure, skipped } = tally;
  const values = [correct, incorrect, unsure, skipped];
  if (values.some(n => !Number.isInteger(n) || n < 0) ||
      values.reduce((sum, n) => sum + n, 0) !== tasks.length ||
      (ease !== null && !ratings.includes(ease))) {
    throw Error("Invalid study totals");
  }
  return {
    schema: "myfinance.usability.v1",
    source: automated ? "automated-test" : "unverified-session",
    tasks: tasks.length,
    correct, incorrect, unsure, skipped, ease,
  };
}

// A fixed destination prevents a result, account or navigation state from
// becoming part of the URL. Automated sessions are not field reports.
export function feedbackText(data) {
  if (data.source !== "unverified-session") return "";
  const summary = studySummary(data, data.ease, false);
  return `MyFinance v1 (unverified session) · ${summary.correct} correct, ${summary.incorrect} incorrect, ${summary.unsure} unsure, ${summary.skipped} skipped. Ease: ${summary.ease ?? "unrated"}.`;
}

export function feedbackInvite(source) {
  if (source !== "unverified-session") return "";
  return `<p id="usDraft"></p>
    <div class="us-actions"><button id="usCopy">Copy totals and rating</button></div>
    <p role="status" id="usCopied"></p>
    <p>Want to help? <a href="https://github.com/AryanSaini26/MyFinance/issues/76" target="_blank" rel="noopener noreferrer">Give feedback on GitHub</a>.
    Comments are public. Paste only the line above or describe a confusing step. No files or financial details.</p>`;
}

function evidence(host, id, forecastView) {
  if (id === "timing") {
    // Use a disposable schedule instead of sample mode, which has usage counters.
    const months = { [sampleMonth]: { flow: { ...example }, expenses: [], bills: [] } };
    forecastView(host, { state: { months }, month: sampleMonth, compact: true });
    const get = selector => host.querySelector(selector);
    get("#extraCost").remove();
    get("#costForm").inert = true;
    get("#costForm").querySelectorAll("input,button").forEach(el => { el.disabled = true; });
    get(".flow-top .seg").remove();
    get(".flow-foot").remove();
    get("#cashReadout").before(get(".what-if"));
    return () => get("#latePay").getAttribute("aria-pressed") === "true";
  }
  // Mount off-screen, then bring only the read-only result and trail into the
  // document. File inputs, review controls and download links stay detached.
  const detached = document.createElement("div");
  statementView(detached);
  detached.querySelector(`[data-case="${id}"]`).click();
  const result = detached.querySelector("#rcBoth");
  const trail = detached.querySelector(".rc-steps");
  result.querySelectorAll(".rc-review,.rc-switch,.rc-nav").forEach(node => node.remove());
  trail.querySelector(".rc-nav").remove();
  host.classList.add("rc");
  const details = document.createElement("details");
  details.className = "us-trail";
  details.innerHTML = "<summary>Inspect the statement rows</summary>";
  details.append(trail);
  host.append(result, details);
  return () => true;
}

function options(labels) {
  return labels.map((label, i) =>
    `<label><input type="radio" autocomplete="off" name="studyChoice" value="${i}"><span>${label}</span></label>`
  ).join("");
}

function download(summary) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "MyFinance-study.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function studyView(root, forecastView) {
  if (!document.getElementById("studyStyles")) {
    const css = document.createElement("link");
    css.id = "studyStyles";
    css.rel = "stylesheet";
    css.href = "/myfinance/usability.css?v=50";
    document.head.append(css);
  }
  const get = selector => root.querySelector(selector);
  const stop = '<button type="button" class="us-plain" id="usStop">Stop and erase</button>';
  const exit = '<a href="#overview">Back to overview</a>';
  let order = [], tally = empty();
  const show = html => {
    root.innerHTML = `<div class="us">${html}</div>`;
    if (get("#usStop")) get("#usStop").onclick = clear;
    const heading = get("#usTitle");
    heading.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  function clear() {
    order = [];
    tally = empty();
    show(`<section class="us-sheet us-single">
      <h2 id="usTitle" tabindex="-1">Study cleared</h2>
      <p>No answers or totals remain in this view. Any file you downloaded stays on your device.</p>
      <div class="us-actions">${exit}<button id="usAgain">Start over</button></div>
    </section>`);
    get("#usAgain").onclick = intro;
  }
  function intro() {
    show(`<section class="us-sheet us-single">
      <div class="us-meta">3 tasks · About 3 minutes</div>
      <h2 id="usTitle" tabindex="-1">Review a forecast and two statements</h2>
      <p>Help check how clearly the app explains a fictional month. You won’t need a bank file or an account.</p>
      <ul class="us-notes">
        <li><b>You choose what to answer.</b> Skip any task or stop at any time. There’s an optional ease rating at the end.</li>
        <li><b>Your totals stay in this tab.</b> The study counts correct, incorrect, unsure and skipped tasks. It keeps no answer history, personal details or account data.</li>
        <li><b>Nothing is submitted.</b> Stop or reload to clear your progress. You can download the totals and rating yourself. Detected test runs are labelled separately.</li>
      </ul>
      <div class="us-actions"><button id="usStart" class="primary">Agree and start</button>${exit}</div>
    </section>`);
    get("#usStart").onclick = () => {
      order = [...tasks];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      next();
    };
  }
  function choose(accept) {
    const button = get("#usNext");
    get(".us-answer").onchange = () => { button.disabled = !get(".us-answer input:checked"); };
    button.onclick = () => {
      const choice = get(".us-answer input:checked");
      if (choice) accept(Number(choice.value));
    };
    get("#usSkip").onclick = () => accept(null);
  }
  function next() {
    if (!order.length) return feedback();
    const task = order.pop();
    const number = tasks.length - order.length;
    show(`<section data-study-task="${task.id}">
      <div class="us-bar"><span class="us-meta">Task ${number} of ${tasks.length} · Fictional data</span>${stop}</div>
      <h2 id="usTitle" tabindex="-1">${task.title}</h2>
      <p id="usQuestion" class="us-question">${task.prompt}</p>
      <div class="us-layout">
        <div class="us-evidence"></div>
        <div class="us-sheet us-answer">
          <fieldset aria-describedby="usQuestion"><legend>Your answer</legend>
            ${options([...task.answers, "I’m not sure"])}
          </fieldset>
          <div class="us-actions"><button id="usNext" class="primary" disabled>Continue</button><button id="usSkip">Skip task</button></div>
        </div>
      </div>
    </section>`);
    const ready = evidence(get(".us-evidence"), task.id, forecastView);
    choose(index => {
      if (index === null) tally.skipped++;
      else if (index === task.answers.length) tally.unsure++;
      else if (index === task.correct && ready()) tally.correct++;
      else tally.incorrect++;
      next();
    });
  }
  function feedback() {
    if (tally.skipped === tasks.length) return finish(null);
    show(`<section class="us-sheet us-single us-answer">
      <div class="us-bar"><span class="us-meta">Optional feedback</span>${stop}</div>
      <h2 id="usTitle" tabindex="-1">How easy was it to interpret the screens?</h2>
      <fieldset aria-labelledby="usTitle">${options(ratings)}</fieldset>
      <div class="us-actions"><button id="usNext" class="primary" disabled>See results</button><button id="usSkip">Skip rating</button></div>
    </section>`);
    choose(index => finish(index === null ? null : ratings[index]));
  }
  function finish(ease) {
    const data = studySummary(tally, ease, navigator.webdriver);
    show(`<section class="us-sheet us-single">
      <div class="us-meta">3 tasks · ${data.source === "automated-test" ? "Automated test" : "Unverified session"}</div>
      <h2 id="usTitle" tabindex="-1">Your local summary</h2>
      <dl id="usTotals">${Object.entries(tally).map(([key, count]) =>
        `<div><dt>${key}</dt><dd>${count}</dd></div>`).join("")}</dl>
      <p>Ease rating · ${ease || "Skipped"}</p>
      <details class="us-key"><summary>Review the three examples</summary>
        ${tasks.map(task => `<p><b>${task.title}.</b> ${task.detail}</p>`).join("")}
        <p>The payday task requires leaving the late setting selected.</p>
      </details>
      <p>Nothing was sent. The optional JSON file contains these counts, your rating, the session label and the study version. You decide whether to share it.</p>
      ${feedbackInvite(data.source)}
      <div class="us-actions"><button class="primary" id="usDownload">Download summary</button><button id="usStop">Erase results</button>${exit}</div>
    </section>`);
    const draft = get("#usDraft");
    if (draft) {
      const text = feedbackText(data);
      draft.textContent = text;
      const status = get("#usCopied");
      get("#usCopy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(text);
          status.textContent = "Copied to your clipboard. Nothing was posted.";
        } catch {
          status.textContent = "Select the summary line above to copy it manually.";
        }
      };
    }
    get("#usDownload").onclick = () => download(data);
  }
  intro();
}
