# Payment review

Use **Check statement against account → select account → Review bills** in the authenticated dashboard. It works independently of a statement upload. Use a migrated database and a private Go worker from this release. The browser never connects directly to that worker.

## Walkthrough

Create an 80.00 CAD occurrence. Link a 50.00 debit, then 10.00 from another debit. The remaining amount steps from 80 to 30 to 20. Reverse the first link. The second payment still applies, both debits remain posted and the unpaid amount becomes 70. The history names the earlier entry that was reversed. Refresh from another browser to see the same result.

The public [two-payment example](https://myfinance.aryansaini.dev/#activity/bills) uses the same arithmetic with two fictional entries. Choose **Review two payments**. Its edits affect the sample forecast. The example saves only action names and a version in this browser's IndexedDB. Reset links clears those choices. Signed-in allocations live in PostgreSQL. No guest record is uploaded or synchronized with a private account.

## Private cash forecast

After selecting Review bills, choose a first day, enter that day's opening balance and load 30, 90 or 365 days. The opening balance stays in the tab. Include all earlier transactions in that amount and exclude activity on the first day itself. The new inbox parameter `period: {start, days}` requests daily posted totals alongside all invoice balances in one read-only, repeatable-read PostgreSQL snapshot. The 50-entry picker limit applies only to matching.

The projection shows closing cash, outstanding commitments, the lowest daily close and the first negative day. Overdue amounts are reserved on day one. Only the latest unpaid amount is reserved on each original due date, including any adjustments and linked refunds. A proposed link changes the reserve without creating a new debit. For example, a 100 opening balance, a 30 posted debit and a 60 invoice leave 10 before matching and 40 after linking that debit. Reversing restores 10.

These are end-of-day scenarios using recorded transactions and bill occurrences. They do not predict unrecorded income or intraday overdrafts. A changed active posting pauses the forecast until reviewed. Refresh after a sync. Refresh clears draft edits and fetches a new snapshot.

## Boundaries

* Each occurrence has a UUID and a due date. The original amount is the first event. Correcting the invoice changes its total explicitly. The unpaid amount is the current total less linked debits plus linked refunds. It cannot be negative or exceed the current total.
* A refund is a separate positive, settled posting against a specific payment. An unlink changes the classification only. Reverse dependent refund links first. If an earlier total reduction would leave a negative balance, restore the invoice total before undoing the refund.
* The private inbox shows the 50 most recent postings and sorts invoices by unpaid amount. It is a review workflow, separate from the spending dashboard. Treat the unpaid balance as an outstanding commitment, never as another debit. No money moves and no recurring template is rewritten.
* All edits include an operation UUID and expected occurrence revision. Retrying the same command returns its original receipt. Reusing an ID with different content or submitting a stale edit returns 409. Read the history to get the latest state. Never silently replay a stale command as a fresh one.
* The account lock serializes allocations across bills. A second query sees earlier commits at READ COMMITTED. A row lock on the new posting holds its signed value through commit. An edited, removed or pending posting flags affected links for review at read time. No background process reclassifies transactions. Release incompatible old links before using a corrected bank amount.
* The account lock trades concurrency within a single account for a simple shared spending limit. History reads scale with the number of events on an invoice. Before enabling high-volume workloads, measure wait times, page the inbox and history, and reconcile the projected unpaid amounts against a separate ledger reconstruction.

## Contract and checks

Use POST `/api/accounts/bills` with the existing session and origin requirements. Supply accountId, currency and action. The inbox lists occurrences and potential postings. A read needs occurrence. An open also needs operation, expected 0, due_on and cents. Later edits require the latest expected revision and their own operation ID. Allocate uses a negative signed posted value, posting ID and positive cents. Refund uses a positive posted value and also targets the original allocation operation. Reverse targets the operation. Adjust supplies the new invoice total in cents. The server supplies the user identity.

Run the normal database migrations, application integration tests and Go race suite on disposable PostgreSQL. The Go fixture creates its own schema to isolate the two-connection test from the syncer's database resets. The Chromium dashboard check exercises two pages editing the same sample, a reload, a corrected invoice and a reset. None of these tests establishes how accurately a person matches a real invoice.
