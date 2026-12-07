# ADR-0003: Redis Inventory Authority and Sharded Persistence

**Status:** Accepted as the proposed design direction; implementation, safety and capacity validation pending.  
**Date:** 2026-12-07  
**Recorded by:** TangTangYang  
**Supersedes:** The inventory authority and persistence-boundary decisions in [ADR-0002](ADR-0002-message-broker-selection.md). Redis Streams, EDA broker topology and CQRS remain in force. [ADR-0001](ADR-0001-architectural-pattern-selection.md) and ADR-0002 remain unchanged.

## Context

Review feedback identified a potential bottleneck: the previous design authorized provisionally in Redis but required a final stock/quota transaction in MySQL for every order. At a theoretical 50,000 purchase attempts per second, a single hot SQL inventory row or database could limit throughput and increase queue latency. The review also called for explicit worker registration/acknowledgement, nonblocking recovery, and a load test. These are review-derived design concerns, not measured performance results.

## Options

| Option | Benefits | Trade-offs |
| --- | --- | --- |
| Retain MySQL authorization | Strong transaction boundary; simpler recovery | Hot stock rows and SQL throughput constrain order progression |
| Redis authority, async MySQL persistence | Fast per-shard atomic authorization; independent persistence scaling | More demanding ownership, durability, quota routing and recovery |
| Consensus-backed reservation service | Stronger fault model | Extra technology and latency; separate ADR if required |

## Decision

Redis is the live authority for available stock, active reservation quota and order/payment/expiry transitions. MySQL stores durable event history and versioned order/inventory snapshots for audit, reporting and recovery; it does not re-authorize purchases. The command tier uses Redis 7.2+ with same-slot Lua and Redis Streams. Read caches are separate and advisory.

- Route each verified user/activity pair deterministically to one fixed inventory bucket for the sale epoch. All relevant keys use a common hash tag. Allocate disjoint stock budgets whose sum equals configured event inventory. No unrestricted fallback to a different bucket; quota is local because the user cannot route elsewhere. Rebalance only during a fenced freeze after accounting for stock, pending events and affected quotas. Bucket stock may be exhausted while other buckets have stock.
- Lua checks identity, eligibility, quantity, quota, request ID, epoch and capacity, then reserves and appends a versioned event. Lua isolates operations but does not roll back partial writes on error. Prevalidate types, journal intent, quarantine uncertainty and reconcile; never blindly retry with a new ID.
- The lifecycle group creates a pending order in Redis, starts the payment deadline and emits a state event. A separate persistence group routes events to MySQL by stable bucket/order ownership, commits an idempotent event and monotonic snapshot, then acknowledges. SQL cannot independently reject a valid authorized reservation for stock reasons. Business validation failures in persisted records freeze affected work for investigation.
- All consumer groups register explicitly, use finite blocking reads and operation deadlines, reclaim pending entries, retry with backoff and acknowledge only after a durable result or durable quarantine. Preserve unresolved obligations.
- Persist through bounded worker concurrency, per-shard connection pools, small batches and a database router. Limit total outstanding events, pending age and Redis memory; stop admission before exhaustion. Retain events until required groups and recovery checkpoints are safe.

## Safety and failure model

For each bucket: available + active reserved + paid = allocated stock; all values are nonnegative. Each user/activity has active reserved + paid <= 2. Each request and payment has a stable unique ID; state changes use monotonic versions. Payment and expiry are mutually exclusive Redis transitions; duplicate expiry cannot release twice.

Use noeviction, AOF and replicas. Check bounded durability on the same connection after Lua (e.g. WAITAOF on Redis 7.2+); if the policy is not met, return uncertain and recover the original ID. Streams can expose events before the producer completes its durability check. Consumers must verify durability before external effects, e.g. a same-primary barrier write followed by bounded WAITAOF covering earlier entries, and verify the active epoch. Do not equate this with consensus or guaranteed lossless failover.

Inventory shards must not automatically reopen on Redis promotion. An ownership control plane maintains epochs and disables routing on uncertainty; before another primary can authorize, fence the former writer (including direct access), verify the complete journal/event history and reconcile against MySQL checkpoints. If completeness cannot be proven, quarantine the affected inventory allocation and obligations; do not reconstruct free stock from a lagging MySQL snapshot or sell it again. A new sale epoch cannot reuse uncertain units or bypass user quota. Availability may be sacrificed. The production fencing protocol and failure-domain durability must be validated; if required, adopt a stronger consensus-backed design under a future ADR.

## Consequences

The synchronous purchase path no longer waits for SQL. The database may still be a bottleneck for persistence, so admission is bounded by available stock and sustainable downstream capacity. Sharding reduces shared-row contention but introduces routing and recovery complexity. The 50,000 event ingestions/s, P99 <50 ms and zero-overselling targets are unverified. Run high-stock, hot-bucket and failure tests before claiming compliance.

## References

- [Redis Cluster write safety](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
- [WAITAOF](https://redis.io/docs/latest/commands/waitaof/)
- [XREADGROUP](https://redis.io/docs/latest/commands/xreadgroup/)
- [XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/)
