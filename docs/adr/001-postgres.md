# Commit a complete page set under one fence

**Accepted.** PostgreSQL stores ledger entries and per-item cursors. Claim a lease, release the connection while waiting on the provider, and verify the claim’s fence before publishing changes with the new cursor in a single transaction. A stale worker cannot publish over a newer claim.

A process mutex cannot coordinate replicas. Holding a database lock across provider calls would make slow responses consume connections. The sync process uses pgxpool as the sole idle pool, with at most ten connections. Preserve migrations and the item key when rolling back a worker image.
