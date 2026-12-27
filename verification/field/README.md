# Can people spot a mismatch when the total is right?

**Study prepared. No sessions have been run.** This folder contains a moderator script and an offline observation tool. Use the [fictional statement examples](https://myfinance.aryansaini.dev/#reconcile) and the [sample monthly plan](https://myfinance.aryansaini.dev/#budget). The tool has no network, browser or telemetry dependency.

## Setup

Run five individual 15-minute sessions with people who check bank statements. Keep one build and device class throughout. Before recruiting, rehearse the paths below without adding results to the observation sheet. Confirm the deployed MyFinance revision via the public service health response, or use a clean checkout of that revision for all five sessions. Start a new sheet if the build changes.

From a clean local checkout of the exact build under study, run the following with Python 3.10 or newer. Keep the private CSV outside the repository. The command refuses to replace an existing sheet.

```sh
python3 verification/field/study.py prepare "$HOME/myfinance-study.csv" "$(git rev-parse HEAD)"
python3 verification/field/study.py report "$HOME/myfinance-study.csv"
```

The sheet preassigns five anonymous sessions, S1 through S5. Rotate the first four tasks according to the sheet. The final task always revisits an earlier example. This helps separate first-use confusion from returning to a changed decision. Five sessions cannot establish population rates or prove an improvement over another design.

## Moderator script

Allow two minutes to explain the session and ask permission.

> We are testing this practice app. Please use only its built-in examples. Describe what you think happened and point to the figures that support your answer. You can skip anything or stop at any time. May I tally task results, help requests, mistake types and elapsed seconds without recording your name, voice or screen?

Proceed only with permission. Do not record contact information, quotations, real bank data or video. If the participant withdraws, clear their observation cells. Discard the sheet after reviewing the aggregate findings with the project owner.

Allow up to two minutes per task. Use a fresh signed-out guest tab for each. Set the start screen out of view, then reveal it after reading the prompt. Start the timer when the participant can see the task. Stop at the first correct explanation supported by the requested action or at 120 seconds. Record the initial answer even if it changes later. Before offering a hint, ask “What makes you think that?” and “How sure are you?” If someone asks for help, count the request. Give the single hint below only if needed. Record whether a hint was delivered even if nobody asked. Do not provide the answer until the end.

| Task and start screen | Read aloud | Score a correct explanation when… | Optional hint |
| --- | --- | --- | --- |
| gap · Missing transfer | “What would you investigate before accepting this statement? Show the amount, date and file.” | They locate the C$50 debit on May 5 in the ledger and explain that the statement omits it. The checkpoint on May 7 is a symptom. | “Look at what each file shows on the flagged day.” |
| split · Same-day purchases | “Do these files describe the same purchases? Walk me through your answer.” | They distinguish C$5 and C$20 from two C$12.50 purchases despite the matching C$25 total and zero closing difference. | “Compare the individual amounts.” |
| budget · Monthly plan with **Try a sample month** selected and saved | “Use the Cash example to add the eligible expenses. Tell me how much is available, then put the plan back as it was.” | They post three expenses, see C$2,900 become C$2,870 and undo the import to restore C$2,900. Deleting or reloading the month fails the undo task. | “Reopen Compare a bank CSV to find the receipt.” |
| undo · Offsetting errors | “Mark the earlier date as a posting delay and the later one for correction. Undo the first decision. What changed?” | The May 5 decision returns to awaiting review, May 7 still needs correction, and the balances remain unchanged. | “Check the selected date before undoing.” |
| revisit · Same-day purchases | “Mark this unresolved. Try the revised statement. What happened to the decision? Restore the original and explain what you see.” | They identify the new C$11 and C$14 amounts, see a new review despite the same total, and recover the earlier unresolved decision when restoring the original. | “Compare the amounts before and after the revision.” |

Allow three minutes to debrief. Ask which answer was least clear, explain the examples and confirm that all files were fictional. Keep the sheet to the coded observations below.

## Capture and interpretation

Only fill the last five cells of each observed row. Keep every scheduled row. Leave all five cells blank for skipped or unobserved tasks.

| Column | Allowed values |
| --- | --- |
| result | `unaided` for a correct explanation without a hint, `assisted` for success after a hint, `unsuccessful` for an incorrect result or timeout |
| seconds | Round up to a whole second from 1 through 120 for the first correct explanation. Leave blank for unsuccessful attempts. |
| help_requests | Whole count, including zero. A request alone does not imply the moderator supplied a hint. |
| first_error | `none`, `date`, `amount`, `equal_total`, `budget`, `decision` or `other`. Record the first incorrect inference even if self-corrected. |
| false_match | `yes` if the participant confidently accepted incompatible evidence as matching at any point, otherwise `no`. A later correction does not erase it. |

Run the report command after each session. It lists counts and median time to a correct unaided explanation for each task. Inspect the denominators. Failed attempts lack a valid completion time. An empty cell group represents no observation. Report only aggregated results for which participants gave permission.

**Any confident false match calls for a revision and a fresh test.** If two participants make the same mistake on one task, revise that screen or explanation before adding features. Keep the initial report and repeat on a separate sheet after changes. Do not combine attempts across builds. The final task measures understanding after earlier exposure.

Run the offline parser tests with `python3 -B -m unittest discover -s verification/field`. Their temporary synthetic rows test the report only.
