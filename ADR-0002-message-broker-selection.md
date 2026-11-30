# ADR-0002: Replace Kafka with Redis Streams

**Status:** Accepted (design decision; implementation and benchmarks pending)  
**Date:** 2026-11-30  
**Recorded by:** TangTangYang  
**Related:** [ADR-0001](ADR-0001-architectural-pattern-selection.md); supersedes only its message-broker technology decision. EDA and CQRS remain in force. ADR-0001 is retained unchanged as historical evidence.

## Context

The Online Ticket Flash Sale System uses Redis for preheated reads and atomic inventory admission, and MySQL for orders. Following classroom feedback to avoid unnecessary infrastructure, we reconsider the original broker choice. The SRS requires asynchronous peak shaving (FR-3.1–3.6), quota enforcement (BR-1), timeout handling (FR-4.1–4.4), and scalable, reliable processing (NFR-PER-1–3, NFR-SAF-1–2, NFR-QUA-1–3).

## Considered options

| Option | Benefits | Trade-offs |
|---|---|---|
| Apache Kafka | Durable distributed event log, replay and partitioned throughput | Additional platform, operational complexity and cross-system reservation/publication coordination |
| RabbitMQ | Mature work queues, acknowledgments and routing | Additional broker and separate failure boundary |
| NATS JetStream | Lightweight persistent messaging, acknowledgments and replay | Additional broker and coordination with inventory |
| Redis Streams | Reuses existing Redis technology; consumer groups, pending recovery and same-slot Lua coordination | Memory growth, hot keys, shared command-side failure domain, durability/retention require care |
| Process-local queue | Simplest prototype | No inherent shared durability or multi-instance coordination |

## Decision and rationale

Use Redis Streams (Redis 7.x) as the event channel for EDA broker-style communication, retaining CQRS. Use a separate logical/deployable read-cache tier from the protected command-side Redis inventory and streams. Keep related inventory, quota, reservation and stream keys co-located by activity hash tag. Workers consume via XREADGROUP, acknowledge only after MySQL commit, and reclaim pending entries via XAUTOCLAIM. Do not equate FIFO insertion order with completion order or exactly-once processing.

The design avoids introducing a separate broker technology while addressing the cross-system gap between Redis pre-deduction and event publication. Lua provides isolation, not automatic rollback after script errors; validate key types, capacity and inputs, record the reservation/request, and reconcile uncertain results. Redis persistence and replication reduce loss risk but are not an unconditional zero-loss guarantee. MySQL remains authoritative for confirmed orders, stock and quota; transactional checks preserve the no-oversell invariant even after Redis failover.

## Consequences

- Lower technology diversity and simpler initial deployment.
- Read and command workloads can scale independently; consumers scale to measured database capacity.
- A hot activity may still saturate one shard; use bounded admission or explicit allocation buckets rather than assume linear scaling.
- Configure command Redis with no eviction, AOF, replicas, bounded admission and safe retention; do not trim unprocessed entries. Use a dead-letter stream with explicit recovery/reconciliation.
- Configure a durability confirmation policy (e.g. Redis 7.2+ WAITAOF where supported) and measure its latency. If acknowledgement is uncertain, return an indeterminate status and retry with the same request ID.
- Use transactional outbox for committed changes, idempotent versioned projection updates and durable timeout scanning. Fail closed during uncertain inventory recovery.

## Validation and reconsideration

The original 100,000 QPS / 50,000 TPS / P99 <50 ms and 99.99% availability targets remain unverified. Run workload and fault-injection tests. Reconsider a separate broker if stream memory, hot-shard throughput, required durability, or failure isolation cannot meet validated requirements.

References: [Redis Streams](https://redis.io/docs/latest/develop/data-types/streams/), [Redis Lua API](https://redis.io/docs/latest/develop/interact/programmability/lua-api/).
