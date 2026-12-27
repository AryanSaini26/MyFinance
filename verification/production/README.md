# What broke during the first payment replay?

The [Chicago public payments dataset](https://data.cityofchicago.org/Administration-Finance/Payments/s4vu-giwb) mixes year-only text with complete US-formatted dates. Treating them as ISO dates stopped the first import. We now select rows containing two slashes and parse the calendar date strictly. No year-only row is assigned an invented day.

[Measured CI run](https://github.com/AryanSaini26/MyFinance/actions/runs/50840308617) · [Source manifest](source.json) · [Replay log](replay.log) · [Panel observations](live.json)

Only USD amounts and check dates are requested, without names, payment numbers or account details. This is a bounded sample ordered by the source text and amount. It is neither random nor a chronological window. The live API can change. The manifest records the query, range, row count and response digest. These observations represent the captured run.

## Check the handoff from Python to Go

New runs record both the raw download digest and a separate `normalized_sha256` for the two-column CSV. Negative zero is written as 0.00 to match PostgreSQL. Before opening the test database, Go checks the normalized file against the adjacent manifest, requires two fields per record and compares row counts. It validates calendar dates and canonical USD amounts at PostgreSQL’s precision, then independently calculates first and last dates, distinct days and net cents. Totals use arbitrary-precision integers so large batches remain exact. A missing total fails even when the true total is zero. The replay parses those same bytes. A date change or a pair of offsetting edits can preserve both the count and the net amount, so comparing totals would miss them.

The digest detects a mismatched export. It cannot authenticate the upstream source or detect an error shared by the exporter and its manifest. Older checked-in evidence predates this field. Keep each fresh pair together. Run `go test -run '^TestPaymentRecords$' ./internal/syncer` from `services/sync` for offline examples, including duplicate payments that must remain separate.

## Checks

1. Connect a single disposable tenant. Inject a provider error before sending any rows. Verify the ledger remains empty.
2. Map 50,000 observations to stable row positions for this replay only. Equal values on the same date are legitimate separate observations. Publish in 500-row batches through the Go sync path, with a controlled 2.1-second provider delay on the first batch.
3. Compare row identity, sign, exact cents, currency, date, account owner and item at each pass. Redeliver the same inputs. After 100,000 deliveries there were 50,000 transactions and 50,000 ledger events. The projection rebuilt the same signed USD total. Both passes together took 18.983 seconds including the deliberate stall and row checks, excluding source retrieval, setup and projection.
4. Start real Tempo and Grafana containers. Send the service's OTLP traces. Import the dashboard, execute its three TraceQL queries through Grafana's datasource proxy, fetch the resulting trace IDs and check span names, duration or status. Open the saved dashboard with Chromium. The live-evidence artifact includes the screen capture. The 50-row publication panel is capped.

Run **Public payments and live Grafana** in Actions on a fork. All writes target a fresh PostgreSQL service on the hosted runner. The dashboard is temporary. The public records are real. The connection, arrival schedule, faults and delivery IDs are test inputs. These results do not measure live customer traffic or bank uptime. Never use a production database for these tests.

A separate read-only check on the deployed private application retrieved AAPL prices and options and MSFT archived daily data. The initial MSFT query waited for a history scan. The public stock preview now requests a single weekday with a 4.5-second provider budget before the separate history request. A missing holiday quote cannot stop that request, and a single observation never implies a zero return.

## What happens when a provider changes its page boundaries?

The current replay retains the two passes measured above and adds a third. It walks the same source rows backwards in pages of at most 317. Each page after the first includes the final row of the previous page, modelling an inclusive resume cursor. The original export position stays attached to the payment even when the order changes. An equal date and amount under another ID still represents a separate payment.

For a 50,000-row input the final pass sends 50,158 deliveries across 159 pages. All three passes together should publish 359 batches, advance the cursor 359 times and leave exactly 50,000 transactions and 50,000 ledger changes. The test checks individual rows, event coverage and ownership after every pass. The earlier two-pass timing above excludes this third pass. No real bank IDs or live account writes are involved.

## Distinguish payment replay from recovery

The 50,000-payment study above tests import integrity. The [separate recovery drill](../soak/README.md) uses synthetic tenants and a fresh database for each phase. The two samples have different input distributions and are reported separately.
