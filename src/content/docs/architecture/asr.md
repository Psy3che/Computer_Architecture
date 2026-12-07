---
title: Architecturally Significant Requirements
---
These requirements have a direct effect on component boundaries, data ownership, communication or deployment. The exact requirement wording is in [SRS v1.2](/Computer_Architecture/requirements/ticket_srs/).

| Requirement | Design response | Verification |
| --- | --- | --- |
| FR-2.1–2.4 | CQRS, preheated read model, versioned projection | Hot-key load and projection lag |
| FR-3.1–3.3 | Redis Lua authority + Redis Streams; 202 queueing | Last-ticket race, P99 latency |
| FR-3.4–3.5 | Registered groups, Redis state transition, idempotent sharded SQL archive | Duplicate delivery and quota tests |
| FR-3.6 | WebSocket and polling | Disconnect recovery |
| FR-4.1–4.4 | Conditional Redis payment/expiry and versioned events | Deadline and payment race |
| NFR-PER-1 | 100k read QPS, 50k event TPS target | Separate workload tests |
| NFR-PER-2 | P99 below 50 ms target | Measure safe admission latency |
| NFR-PER-3 | Independent worker scaling | Backlog and DB saturation test |
| NFR-SAF-1, BR-1 | No overselling and at most two tickets | Verify inventory and quota invariants |
| NFR-SAF-2 | Bounded buffering, ownership fencing and recovery | Database outage test |
| NFR-QUA-1/2 | 99.99% availability, healthy lag <=3 s targets | Failover and lag measurement |
| NFR-SEC-1/2 | TLS 1.3 and per-user endpoint limit | Security and throttling test |

## Workload scenarios

Assume one purchase attempt and two queries per user in twenty seconds.

| Users | Purchase attempts/s | Reads/s |
| ---: | ---: | ---: |
| 1,000 | 50 | 100 |
| 10,000 | 500 | 1,000 |
| 1,000,000 | 50,000 | 100,000 |

These estimates are arrival rates, not measured capacity. Actual accepted messages depend on inventory and admission controls.
