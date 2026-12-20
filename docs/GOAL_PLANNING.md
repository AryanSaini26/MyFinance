# MyFinance — savings goals and deterministic planning

## Run the feature

On the goals branch, follow the repository's normal mock-mode setup. Run the existing migration command before starting the web app. In the dashboard choose Goals, select CAD or USD, create a named goal with a target amount and month, record a positive contribution (or negative withdrawal), then enter a full-month income and expense assumption and run a 1–120 month projection. The browser-only preview implements the same scenario math over synthetic session data.

Goal contributions are **manual earmarking records**, not bank transfers, verified balances, investment recommendations or additional spending. Enter each actual saved amount in only one goal. The v1 planner does not tie recorded savings to an account balance, forecast income from transaction history, model taxes or promise a future return. It never combines currencies.

## Architecture decisions

1. A new checksummed migration adds user-owned goals and append-only signed contribution records. Currency belongs to the goal. A composite foreign key protects tenant ownership; every route derives the user from the authenticated session.
2. A bounded active-goal creation transaction locks the user row. A contribution transaction locks the goal row, checks the existing per-goal idempotency key, then verifies that the new sum remains between zero and the target before inserting. An identical retry returns the existing event; conflicting payloads return 409. Archiving retains prior events and stops new ones. The cap is 100 active goals per account; the initial UI does not implement restoring archives or editing target metadata.
3. The deterministic forecast sorts by deadline then stable goal ID. For each month it allocates the same shared nonnegative income-minus-expense pool across goals without exceeding a target. Completed goals receive no additional allocation. Overdue goals keep their priority and the starting shortfall is reported, not a historical estimate. A deadline beyond the horizon is explicitly unknown. Negative monthly cash flow has a separate shortfall and cannot fund goals. It is a constant-income/expense planning scenario, not a bank-balance projection.
4. Decimal strings become BigInt integer cents, never floating-point financial arithmetic. Conversion to Number is only used for display, form bounds and validation signs. Forecast complexity is O(G log G + H*G) time and O(G+H) additional space for G goals and H months. The HTTP endpoint accepts at most 120 months. A future iteration can store dated variable cash flows, date-aware recurrence, a per-currency earmark pool, and a durable historical projection ledger.

## Verification

Run `node scripts/benchmark-goals.mjs 1000` with Node 24. Each seeded synthetic scenario has 100 goals and a 120-month horizon, and every month checks allocated + unallocated = nonnegative surplus. The independent aggregate check compares summed goal increases to summed monthly allocations; no goal can exceed its target. The timer excludes fixture generation and checks, and includes scenario computation only (not Postgres, API latency, auth, HTTP, or rendering). The first 20 scenarios warm up the runtime and are excluded from timing/count. Publish actual output on the hardware used; do not extrapolate this to real users or financial balances.

`npm test` covers exact rounding, deadline and rollover boundaries, deficits and seeded conservation checks. The integration tests additionally exercise concurrent retries, competing contributions, ownership, currency isolation and archiving; the Playwright test exercises persistence after page reload and forecasting. They require the complete repository dependencies and a disposable PostgreSQL database. CI results are authoritative for full-system execution.

## Next product work (not implemented)

- Goal editing and archive history; event reversal and export; link earmarks to a manually verified per-currency savings pool and make concurrent allocations respect available funds.
- Detect recurring bill and income candidates locally, ask for confirmation, and distinguish scheduled from posted entries. Add a 90-day calendar that surfaces cash-flow dips on dated assumptions.
- Add named scenario versions and side-by-side comparison with a base plan; avoid mixing scenario projections with ledger state. Support one-off purchases, irregular pay and variable expenses.
- Add read-only balance freshness, net worth by separate currency with timestamped manual FX rates, debt schedule inputs and a transparent user-defined repayment simulator.
- Prioritize durable Go transaction ingestion, short fenced database commits, bulk staged upserts and deterministic recovery as the deeper engineering investment. Benchmark v2 vs the new implementation before claiming improvements.
- Preserve zero paid API dependence with mock data, CSV and optional Plaid Sandbox. No real account linkage or payments in this release.
