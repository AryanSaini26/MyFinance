# Keep practice and bank data separate

**Accepted.** The public practice site handles paper trades and sample budgets. It has its own sign-in and persistence. The self-hosted web service authenticates bank-linked users and the private Go service accepts service calls. Only an independently configured operator credential enables stopped-item recovery.

Reusing a browser cookie for privileged recovery would expose that authority to the web session. Keep metrics and operator routes private. Reject remote plaintext PostgreSQL connections and use verified TLS. Do not trust a forwarded client address unless a trusted proxy replaces it. Keep readiness responses free of account details.
