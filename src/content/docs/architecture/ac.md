---
title: Architectural Characteristics
---
The following priorities are derived from SRS v1.2; priorities are a design interpretation.

| Characteristic | Priority | SRS basis | Architectural impact |
| --- | --- | --- | --- |
| Inventory correctness | Critical | NFR-SAF-1, BR-1 | Redis same-slot stock/quota authorization; fixed routing, fencing and idempotency |
| Scalability | High | NFR-PER-1/3 | CQRS, independent replicas, stream and inventory sharding |
| Performance | High | NFR-PER-1/2 | Preheated cache, asynchronous queue, bounded admission |
| Availability and fault isolation | High | NFR-SAF-2, NFR-QUA-1 | Redundancy, bounded buffer, fail-closed recovery |
| Data consistency | High | FR-2.4, NFR-QUA-2 | Versioned Redis events, read projections and idempotent MySQL archive |
| Security and privacy | High | FR-1, NFR-SEC-1/2, section 6 | JWT, TLS, rate limits, CAPTCHA, access control |
| Maintainability | High | NFR-QUA-3 | Versioned contracts and modular event processors |
| Auditability | High | ADR-0001 context | Correlation IDs and protected event/order records |
| Cost efficiency | Supporting | ADR-0002/3 | Reuse Redis; avoid premature infrastructure complexity |

## Quality trade-off

Inventory safety takes precedence over admission availability when data integrity is uncertain. Eventual consistency is acceptable for browsing, not for confirmed stock or payment transitions. A lightweight broker reduces technology diversity but does not eliminate the need for persistence, capacity testing and recovery logic.
