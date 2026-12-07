# Load Testing Plan

**Version:** 1.2 | **Prepared by:** TangTangYang | **Status:** Planned — no implemented benchmark results.

## Objective

Verify SRS throughput, latency, synchronization and safety with the Redis-authority design. A documentation website is not the application under test; first implement a minimal API, Redis Lua/Streams lifecycle, persistence routing and metrics.

## Workload model

Use k6 distributed arrival-rate executors or equivalent. The 20-second burst represents one purchase attempt and two query requests per user, not one million simultaneous TCP connections. Use separate read and purchase scenarios, pre-generated verified identities/tokens and stable request IDs. Respect per-user limits; report load generator saturation and dropped iterations. Run warmup, burst, steady-state and drain phases; repeat on documented hardware.

| Scenario | Read requests/s | Purchase attempts/s | Burst duration |
| --- | ---: | ---: | ---: |
| 1,000 users | 100 | 50 | 20 s |
| 10,000 users | 1,000 | 500 | 20 s |
| 1,000,000 users | 100,000 | 50,000 | 20 s |

Run two datasets: realistic limited stock (many rejected attempts) and high stock with sufficient distinct users/quota and queue capacity to measure accepted-event throughput. Record attempts, authorized reservations, durable event ingestions, rejections, state-event amplification and archival throughput separately. A sold-out response is not a successful ingestion. Add hot single-bucket, evenly spread buckets and skewed traffic cases. Compare one vs multiple Redis/MySQL shards under the same workload.

## Metrics and acceptance

| Requirement | Metric / criterion |
| --- | --- |
| NFR-PER-1 | 100,000 read QPS and 50,000 accepted purchase event ingestions/s in declared high-stock workload |
| NFR-PER-2 | P99 <50 ms for purchase ingestion including configured durability check; separately report rejected/uncertain and end-to-end order readiness |
| NFR-PER-3 | Worker scaling with lag; no sustained DB saturation or unbounded queue |
| NFR-SAF-1, BR-1 | Zero inventory invariant violations, no duplicate reservation/order/ticket, max two active+paid per user/event |
| NFR-QUA-2 | Healthy-load read projection lag <=3 s from durable authorization |
| NFR-SAF-2 | Safe bounded buffering, fail-closed behavior and verified recovery |
| NFR-QUA-1 | 99.99% target over agreed production observation window; a short burst cannot establish it |

Collect Redis latency, CPU, memory, AOF fsync, replica lag, per-bucket throughput, queue depth, oldest pending age, claim/retry counts, database shard CPU, connections, write rate, batch size, version gaps, p50/p95/p99, error rates and load-generator metrics.

## Correctness and failure tests

| Test | Expected result |
| --- | --- |
| Last ticket with concurrent buyers | Exactly one authorized reservation |
| Repeat same request ID | Same outcome, no extra deduction |
| Same user, alternate route attempts | Rejected wrong bucket; total active+paid <=2 |
| Worker termination before/after durable result | Reclaim; idempotent replay; XACK only after durable outcome |
| Idle XREADGROUP and pending backlog | Finite blocking; independent reclaim progresses |
| Database shard slow/offline | Bounded queue, per-shard isolation, backpressure; no synchronous SQL authorization |
| Redis failover with missing events | Freeze and fence; no automatic reopen; quarantine uncertain inventory |
| Duplicate/out-of-order events | No regression of cache or archive snapshots; gap recovery |
| Concurrent payment and expiry | One valid transition, single release, late capture reconciled |
| Durability timeout / partial Lua error | Recover same request ID; no blind retry or unproven stock release |

Check invariants against independent test evidence (initial allocation, all accepted responses, payment receipts and complete event records), not just the Redis counter being tested. Document failures, RPO/RTO and recovery completeness.

## Test record

| Scenario | Actual QPS/TPS | P99 | Projection lag | Invariant violations | Status |
| --- | --- | --- | --- | --- | --- |
| 1,000 users | — | — | — | — | Not run |
| 10,000 users | — | — | — | — | Not run |
| 1,000,000 users | — | — | — | — | Not run |

Publish hardware, Redis persistence/fencing policy, shard count, database routing, payload sizes, generator count, test script, raw metrics and repeat results. No result has been fabricated.
