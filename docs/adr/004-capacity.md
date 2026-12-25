# Bound worker concurrency before scaling out

**Accepted for this implementation.** Adding workers reduced queue delay in the linked 20-account experiment but increased time spent processing a claim. The experiment does not establish a 100× capacity ceiling.

At 100× arrivals, due items accumulate when the enqueue rate exceeds the number of worker slots divided by mean service time. Separate provider wait from pool wait and commit duration before adding replicas. Each process can open ten database connections.

Each claim can load up to 32 MiB of encrypted checkpoints. As the worker consumes them, it releases each payload and collects pages up to 32 MiB of re-encoded JSON and 100,000 records. Both buffers can coexist. Decoded objects, temporary copies and database writes need additional memory. Measure peak process memory under concurrent claims before raising the worker count.

Avoid a goroutine per item. Cap worker count against memory and connection limits. If commit waits dominate, tune transaction batches and due-item selection first. If the provider throttles requests, respect its delay and let the queue absorb the burst.
