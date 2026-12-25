# Bound worker concurrency before scaling out

**Accepted for this implementation.** Adding workers reduced queue delay in the linked 20-account experiment but increased time spent processing a claim. The experiment does not establish a 100× capacity ceiling.

At 100× arrivals, due items accumulate when worker slots divided by mean service time falls below the enqueue rate. Separate provider wait from pool wait and commit duration before adding replicas. Each process can open ten database connections, and each active claim can buffer up to 64 MiB of page data before decoding overhead. Budget both for peak concurrency.

Avoid a goroutine per item. Cap worker count against memory and connection limits. If commit waits dominate, tune transaction batches and due-item selection first. If the provider throttles requests, respect its delay and let the queue absorb the burst.
