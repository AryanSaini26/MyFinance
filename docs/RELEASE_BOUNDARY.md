# Release boundaries and verification

## Which data belongs where?

| Surface | Allowed input | Retention and deletion | Operator |
| --- | --- | --- | --- |
| Hosted guest | Fictional statements and paper trades | Example decisions disappear on leaving the check. CSV bytes stay in the tab. Remove local exports separately. | Visitor |
| Signed-in practice | Fictional monthly totals and paper orders only | Use the workspace deletion controls. Sign-out only ends the session. See the [privacy notice](../verification/practice/public/myfinance/privacy/index.html). | Account owner and site maintainer |
| Public sync receipt | Fixed server-generated replay only | The dedicated pilot stores synthetic checkpoints. Reset only its isolated store. | Site maintainer |
| Private Railway sandbox | Three seeded entries, mock provider only | Volume data remains across starts. Rebuild fixtures from source. Remove the volume only after confirming its identity, ownership and any required export. | Project owner |
| Local Next.js and Go | Owner-controlled sandbox files | Decisions and operation IDs remain until the associated account is deleted. Account deletion cascades to review history. Keep exports private and expire test backups after validation. | Local operator |

A fingerprint of daily totals is derived data. It can reveal whether a particular candidate matches. Never treat it as anonymous. No bank CSV, merchant, credentials, order text, session data or user identifiers belong in monitoring evidence.

## Provider and access gate

Use the fixed mock or Plaid Sandbox fixtures only. No production Plaid link, real brokerage execution, provider credentials in client code, use of customer records, bulk redistribution or commercial feed access is approved here. Paper references are labeled by venue. A browser observation can explain a review but cannot authorize a signed-in fill. Server checks use an independently fetched book. Queue position, exchange execution and broker-grade data rights are outside this evidence.

Before changing this boundary, the project owner must document each provider's permitted display, caching and export scope, deletion and backup lifetimes, incident contact, restore objective, and who can access each store. An independent reviewer must sign off on tenant isolation, export and deletion, backups, secret rotation and incident response. Record reviewer, scope, date, findings and remediation on a private review record. This review is pending. No production financial data approval is implied.

## Operations

[Guest journey](https://github.com/AryanSaini26/MyFinance/actions/workflows/journey.yml) runs on the canonical public repository using standard Linux runners. This deployment opts into one scheduled slot per UTC day at 13:23, two hosts and a five-minute job ceiling. Set the repository variable `MYFINANCE_JOURNEY` to `off` to stop. The private host and optional replay are outside the probe. A manual or code-release run checks the live deployment without overwriting a daily result. Existing [health checks](https://github.com/AryanSaini26/MyFinance/actions/workflows/myfinance-smoke.yml) continue separately.

The job summary shows up to 28 days of synthetic observations. A slot is eligible once the browser attempts the host. Missing slots include absent or incomplete runner evidence. The first recorded scheduled day starts the series. Failed journeys are retained. Market failures and provider-reported errors are separate. First-view timing includes a fresh browser context. A host cold start is unknown unless measured separately. Never infer uptime or user conversion from these checks. Each daily JSON artifact expires after 32 days. An extended gap beyond artifact retention can reset the series.

For a failure, check host, revision and failing stage before retrying. Compare the other host and the provider result. Preserve the original sample. If the application regressed, restore the last verified site version, then rerun both the guest journey and health checks. If only the book failed, keep trading unavailable until a fresh valid spread returns. For suspected data exposure, stop affected ingestion and access, retain only sanitized timestamps and revisions, rotate affected credentials and have the owner arrange an independent review before resuming. Never send raw financial records to an issue tracker.

For database recovery, run [the cross-runner drill](https://github.com/AryanSaini26/MyFinance/actions/workflows/cold-restore.yml). It interrupts synthetic imports, restores the dump on a fresh PostgreSQL runner and verifies the result again after a second restore and redelivery. Retain only the run link after the one-day artifacts expire. Never use this public workflow with private backups.

## Five-person usability study

Pending. Run individual 15-minute sessions with five people who check statements. Ask permission for anonymous notes. Use only the built-in examples. No recordings, contact details or real statements. Do not coach before scoring. Ask each person to investigate the C$50 gap, explain whether the two same-day grocery files agree and restore a sample budget after posting expenses. Then ask them to undo the first of two decisions and explain what changed.

Record unaided, assisted or unsuccessful outcomes and the first wrong inference. The ledger has a May 5 debit missing from the example statement. C$5 plus C$20 differs from two C$12.50 purchases. The three sample expenses move the available amount from C$2,900 to C$2,870 and undo restores it. Undo on one day preserves the other decision. A confident false match requires revising the explanation and repeating the task. No participant results have been collected here.
