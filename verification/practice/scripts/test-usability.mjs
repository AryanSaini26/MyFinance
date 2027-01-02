import assert from "node:assert/strict";
import { feedbackText, feedbackInvite, studySummary } from "../public/myfinance/usability.mjs";
import { project, sampleMonth, example } from "../public/myfinance/cashflow.mjs";

const tally = { correct: 1, incorrect: 0, unsure: 1, skipped: 1 };
const expected = {
  schema: "myfinance.usability.v1", source: "unverified-session", tasks: 3,
  ...tally, ease: null,
};
assert.deepEqual(studySummary({ ...tally, name: "Synthetic", amount: 24, messages: [] }, null, false), expected);
assert.deepEqual(studySummary(tally, "Difficult", true),
  { ...expected, source: "automated-test", ease: "Difficult" });
for (const bad of [{correct:2}, {unsure:-1, skipped:3}, {skipped:0.5, unsure:1.5}, {incorrect:"0"}])
  assert.throws(() => studySummary({...tally, ...bad}, null, false));
for (const bad of ["", "free text", 3, {rating:"Very easy"}])
  assert.throws(() => studySummary(tally, bad, false));
const low = project(sampleMonth, example, {}, 30, 7).low;
assert.equal(low.date, "2027-05-15");
assert.equal(low.balance, -1500);
console.log("Study fixture and export checks passed using synthetic inputs only.");

const invite = feedbackInvite(expected.source);
assert.match(invite, /Comments are public/);
assert.match(invite, /rel="noopener noreferrer"/);
assert.equal(invite.match(/href="([^"]+)"/)[1], "https://github.com/AryanSaini26/MyFinance/issues/76");
assert.equal(feedbackInvite("automated-test"), "");
assert.equal(feedbackInvite("other"), "");

assert.equal(feedbackText({ ...expected, account: "secret", name: "private", details: [] }),
  "MyFinance v1 (unverified session) · 1 correct, 0 incorrect, 1 unsure, 1 skipped. Ease: unrated.");
assert.equal(feedbackText({ ...expected, source: "automated-test" }), "");
assert.equal(feedbackText({ ...expected, source: "unknown" }), "");
assert.throws(() => feedbackText({ ...expected, correct: "private" }));
assert.throws(() => feedbackText({ ...expected, ease: "private" }));
assert.match(invite, /id="usCopy"/);
