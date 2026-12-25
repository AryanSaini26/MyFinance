# Bound recovery and stop on invalid credentials

**Accepted.** A cancelled worker releases its claim without spending a retry. A transient error uses full jitter subject to the provider’s retry delay. Stop automatic work on terminal provider errors, excessive batches or the fifth failed attempt. The old cursor remains authoritative. The gauge counts stopped items even across restarts.

An infinite retry loop masks persistent problems. An unconditional reset could revive a later failure. Reconnect when credentials are invalid. Otherwise an operator can request one retry matching the owner, item and failed fence. A conflict requires fresh inspection. See [operations](../operations.md).
