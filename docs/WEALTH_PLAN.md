# Wealth planner · first release

Go to **Goals → Wealth planner**, enter amounts and pin a baseline before changing a variable. Compare the required monthly take-home across scenarios. The preview uses synthetic accounts. The authenticated app reads the latest goal records on each calculation. The planner does not write account or goal balances. Currency changes and leaving the view reset the temporary inputs. Only active same-currency goals enter the calculation. Exclude earmarked funds from starting investments.

## Model and contract

POST /api/goals/wealth accepts the strict schema in [wealth-plan.ts](../apps/web/src/lib/wealth-plan.ts). Use decimal strings for amounts, basis points for annual effective return and target inflation, YYYY-MM for the first month and 1-based month numbers for costs. Cash flow is flat for 1 to 50 years. The target is a terminal investment balance expressed in future dollars or inflated at a specified annual rate. Investments never fund costs. The net return input accounts for any assumed fees and taxes. No gross income, tax, investment advice, stochastic risk or live banking inference is included.

For a given monthly savings budget, sum each goal's remaining cost at its deadline plus the optional one-time cost. Treat past due goals as month-one costs and count omitted future goals. Compute the minimum flat savings by taking the maximum of cumulative costs divided by elapsed months, rounded up to cents. Below this floor the forecast reports the first cash failure and suppresses the current portfolio line.

Work backward from zero terminal cash. The reserve needed before a month equals the positive part of next reserve plus costs minus budget. Work forward, grow investments, pay costs and invest only the surplus after reserves. This is a fixed policy even if returns are negative. Cash earns zero. Monthly returns use a 12-place integer root and monthly balances round half up to cents. Increasing the budget can only decrease the reserves required. The new deposit each month is the positive part of budget less due costs and next reserve. Nonnegative growth factors preserve order. Binary search therefore finds the lowest feasible budget in cents, bounded above by total costs plus the final target. Complexity is O(goals + months × log(search range in cents)), with O(goals + months) storage. String outputs preserve monetary precision. Chart coordinates are approximate.

Example with no active goals or extra cost, $25,000 starting balance, $5M nominal target, 25 years, 5% net annual return and $3,750 monthly spending yields $12,141.76 monthly take-home. One cent less misses the target. This is an illustration with fixed assumptions.

## Verification

Run npm test, npm run typecheck, npm run preview:build and npm run build. With a migrated disposable PostgreSQL database, run npm run test:integration and npm run test:e2e using the repository setup. Tests check exhaustive small cases, cent minimality, competing deadlines, deficits, validation, user and currency isolation, pinned comparisons and narrow layouts.

## Next releases

1. Save immutable scenarios against a consistent financial snapshot, add input diffs, support dated income, reserve per account, transfers and scheduled obligations. Expose stale or missing balances. Replay corrected imports and show exactly why results changed.
2. Move slow provider work outside transactions, stage changes and use fenced jobs with atomic cursor publication. Confirm state equivalence after process failures. Complete this before claiming reliable automated updates.
3. Add a reviewed Ontario employee rule pack for a pinned year, then gross income inversion. Keep marginal rate, payroll withholding and annual liability distinct. Require independent examples and clear unsupported cases.
4. Add portfolio reconciliation, controlled shocks and reproducible parallel simulations. Hold market replay and rate alerts until after the core demo has working recovery, benchmarks, user feedback and coverage documentation.
