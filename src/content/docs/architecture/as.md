---
title: Selected Architecture Style
---
## Decision

**Event-Driven Architecture (broker topology) + Command Query Responsibility Segregation (CQRS).**

The former decouples purchase admission and processing, while the latter separates read and command models. Redis Streams implements event channels. Redis is the live authority for inventory, quota and order states. Routed MySQL shards persist events and snapshots asynchronously.

## Supporting patterns

| Pattern | Application |
| --- | --- |
| Producer–Consumer | Admission publishes, workers consume |
| Queue-Based Load Leveling | Bounded event buffering during bursts |
| Cache-Aside | Read projection and controlled refill |
| Atomic Redis journal and event append | Record authorized changes in the owning shard |
| Idempotent Consumer | Duplicate-safe order and projection handling |

## Why this approach?

A fully synchronous design risks database contention during bursts. A full microservice decomposition increases operational complexity. A separate Kafka deployment is not required for the initial architecture; Redis Streams reuses existing technology. ADR-0002 selects Redis Streams; ADR-0003 moves inventory authorization into Redis and adds routed SQL persistence. Both earlier records remain unchanged.

## Risks

Memory pressure, hot activity shards, asynchronous delivery, eventual read consistency and Redis durability limitations require explicit controls. The final architecture is a proposal, not proof of achieved throughput.

[Full software architecture design](/Computer_Architecture/architecture/design/)
