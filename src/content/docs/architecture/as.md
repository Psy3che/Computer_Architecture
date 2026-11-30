---
title: Selected Architecture Style
---
## Decision

**Event-Driven Architecture (broker topology) + Command Query Responsibility Segregation (CQRS).**

The former decouples purchase admission and processing, while the latter separates read and command models. Redis Streams implements event channels. MySQL remains authoritative for confirmed inventory and orders.

## Supporting patterns

| Pattern | Application |
| --- | --- |
| Producer–Consumer | Admission publishes, workers consume |
| Queue-Based Load Leveling | Bounded event buffering during bursts |
| Cache-Aside | Read projection and controlled refill |
| Transactional Outbox | Publish committed changes reliably |
| Idempotent Consumer | Duplicate-safe order and projection handling |

## Why this approach?

A fully synchronous design risks database contention during bursts. A full microservice decomposition increases operational complexity. A separate Kafka deployment is not required for the initial architecture; Redis Streams reuses existing technology. The revised decision is recorded in ADR-0002, while ADR-0001 remains unchanged.

## Risks

Memory pressure, hot activity shards, asynchronous delivery, eventual read consistency and Redis durability limitations require explicit controls. The final architecture is a proposal, not proof of achieved throughput.

[Full software architecture design](/Computer_Architecture/architecture/design/) · [Architecture defense](/Computer_Architecture/defense/architecture-defense/)
