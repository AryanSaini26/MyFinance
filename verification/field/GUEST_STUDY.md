# Guest study protocol

[Open the study](https://myfinance.aryansaini.dev/#study) in a signed-out browser. This is an opt-in, single-session check of how people interpret the app’s own forecast and statement comparisons. It is separate from the [moderated five-task protocol](README.md). The app collects no participant reports. Automated checks do not constitute a user study.

## Running one session

Use one person per session and a consistent build and device class for each round. Invite the person to read the introduction independently. They can decline, skip, stop or reload at any point. No one needs to sign in, share financial details or use their own files. Do not record a screen, audio, name or contact information.

After consent the app shuffles three fictional tasks. Ask the person to work alone, without hints. The displayed options include an explicit unsure response. The app offers a voluntary five-point ease rating after the tasks, unless all three were skipped. It shows explanations only after the rating is submitted or skipped.

| Task | Criterion |
| --- | --- |
| A later payday | Leave one-week delay selected and identify −C$15 on May 15 as the first occurrence of the 30-day minimum. |
| Grocery purchases | Recognize equal totals and unequal individual debits. |
| A statement check | Recognize agreement on posted dates, amounts and counts. |

Each task contributes once to correct, incorrect, unsure or skipped. A correct value without the requested payday setting counts as incorrect. Skipping an unanswered task does not imply an error. All three tasks stay in the denominator.

## Keeping evidence honest

The participant chooses whether to download the on-screen summary. The study retains no task-by-task history, times, URL, identifiers or free text. Its optional JSON includes the schema, source, task count, four outcome counts and optional ease rating. Erasing the page's results cannot delete an exported file. Downloading grants no permission to use or publish the result.

A detected browser test is marked `automated-test`. An `unverified-session` is not proof of a human participant, uniqueness or consent to share. Browser signals can be absent and files can be edited. Count only sessions independently observed with permission, once each. Exclude rehearsals, repeat attempts, automated runs and unsolicited files. Never mix the numbers with the moderated protocol or use screenshots as engagement statistics.

If participants separately allow a moderator to tally results, ask them to read the counts from their own screen. Keep only pooled totals and the distribution of voluntary ratings. Report the number of consenting sessions, all offered tasks and the rating response count separately. Discard any private notes after review. The counts cannot identify which screen caused a mistake or establish that one design is better. Use a separate moderated session to investigate the source of confusion.

## Synthetic checks

From `verification/practice`, run `node scripts/test-usability.mjs` and `python scripts/usability-ui.py`. The latter uses Python Playwright, local app files and fixture endpoints. It checks the signed-in exclusion, voluntary start, keyboard interaction, skipped and incorrect tasks, clear and reload, download fields and absence of writes. For WebKit or Firefox set `STUDY_BROWSER` to `webkit` or `firefox` and optionally set `STUDY_BROWSER_PATH` to a matching executable. These checks never contact a participant or upload a result.
