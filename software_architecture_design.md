# Online Ticket Flash Sale System — Software Architecture Design

**Version:** 1.1 | **Status:** Proposed design, not an implemented or benchmarked system  
**Baseline:** [SRS v1.1](software_requirements_specification.md), [ADR-0001](ADR-0001-architectural-pattern-selection.md), [ADR-0002](ADR-0002-message-broker-selection.md).

## 1. Architecture drivers and scope

Support browsing, eligibility, purchase, payment, expiration, ticket issuance and status notification. The critical drivers are no overselling, two-ticket quota, burst absorption, independent scalability and recoverability. Safety takes priority over admission availability when state is uncertain.

## 2. Pattern identification

| Pattern | Role | Application |
|---|---|---|
| Event-Driven Architecture (primary) | Decouple asynchronous business processing | Redis Streams; processors publish outcome events |
| Broker topology (EDA variant) | Route events without central workflow mediator | Purchase, payment, expiry, projection and notification channels |
| CQRS | Separate query and mutation models | Query Service + read projection vs Command Service + authoritative transactions |
| Producer–Consumer / queue-based load leveling | Buffer bursts and control work rate | Streams and worker pools |
| Cache-aside | Reduce database query traffic | Pre-warmed Redis projection, bounded cache miss refill |
| Transactional Outbox | Reliable publication of committed changes | MySQL outbox row in same transaction, relay retries |
| Idempotent Consumer | Duplicate-safe processing | Unique request/event IDs and conditional transitions |

EDA and CQRS are architectural decisions, whereas Redis Streams is a technology and the remaining mechanisms support the architecture. A full microservices decomposition is not required: these logical components may initially run in a modular application plus workers.

## 3. Logical view

```mermaid
flowchart LR
    U[Users] --> CDN[CDN]
    CDN --> G[API gateway: JWT, CAPTCHA, limits]
    G -->|GET| Q[Query API]
    Q --> RC[(Read Redis and local cache)]
    Q -. Bounded refill .-> DB[(MySQL authoritative)]
    G -->|POST| C[Command API]
    C --> A[Lua Admission]
    subgraph CR[Protected command Redis]
        A --> R[(Stock, quota, request journal)]
        A --> S[(Redis Streams)]
    end
    S --> W[Order workers / Conflict Manager]
    W --> DB
    PG[Payment provider] --> H[Verified webhook handler]
    H --> S
    T[Expiry scheduler] --> S
    T -. Scan due orders .-> DB
    DB --> O[Outbox relay]
    O --> S
    S --> P[Projection processor]
    P --> RC
    P --> R
    S --> N[Notification processor]
    N --> U
    S --> DL[(Dead-letter stream)]
```

**Purpose:** Show how the main components work together.

**How it works:** The gateway separates reads and purchases. Redis checks stock and queues accepted requests. Workers create orders in MySQL. The outbox and projection processor synchronize data; payment, expiry and notification components handle the remaining workflow.


Solid edges show normal communication; dotted edges are bounded refill or recovery. A webhook is acknowledged only after durable acceptance; the provider is retried/reconciled if acceptance fails. Gateway and workers export queue lag, memory, latency, error and inventory metrics.

## 4. Component responsibilities and contracts

| Component | Responsibility |
|---|---|
| API gateway | TLS 1.3, JWT, dynamic token, per-user/IP limit, CAPTCHA, admission control |
| Query API | Event list, approximate availability, order status; projection age and status polling |
| Command API | Validate request ID, activity, quantity; return 202 only after safe admission, not confirmed order |
| Redis Lua admission | Isolated stock/quota check, reserve, journal and XADD; no authoritative sale |
| Redis Streams | Durable-configured buffered communication, consumer groups, pending recovery |
| Order worker / Conflict Manager | Conditional MySQL inventory/quota updates, unique IDs, order state transitions |
| MySQL | Authoritative stock, quota, orders, processed IDs, payment receipts and outbox |
| Expiry scheduler | Scan indexed due pending orders; emit retryable timeout events |
| Projection processor | Apply monotonic versions, reconcile command reservations and update read model |
| Notification processor | WebSocket notifications; GET status fallback |
| Audit/monitoring | Structured events, trace ID, queue lag, errors, safe recovery alerts |

API examples: GET /events/{id}; GET /events/{id}/availability; POST /purchases (requestId, activityId, quantity); GET /purchases/{requestId}; POST /payments/webhook (verified signature). Events contain eventId, requestId, activityId, orderId when assigned, eventType, quantity, aggregateVersion, occurredAt and schemaVersion. Never include raw payment credentials.

## 5. Concurrency and queue management

### Last-ticket example

```mermaid
sequenceDiagram
    participant A as Buyer A
    participant B as Buyer B
    participant R as Redis admission + Stream
    participant W as Worker
    participant D as MySQL
    A->>R: Purchase request A (1 ticket)
    B->>R: Purchase request B (1 ticket)
    R->>R: A reserves last unit, journals and appends event
    R-->>A: 202 Queueing after durability check
    R-->>B: Sold out (provisional availability)
    W->>R: XREADGROUP
    W->>D: Conditional stock/quota update + order + outbox
    D-->>W: Commit
    W->>R: XACK
```

**Purpose:** Show how two buyers compete for the last ticket without overselling.

**How it works:** Redis Lua reserves the ticket for A and rejects B because no provisional stock remains. A receives a queueing response, not a confirmed order. The worker reads the event (XREADGROUP), commits the order and stock/quota changes in MySQL, then acknowledges the message (XACK).


Lua isolates admission operations. Validate all keys and types before mutation; errors do not roll back earlier writes. Record request intent, reconcile partial operations and use the same request ID after a timeout. Stock and quota keys plus stream use a shared activity hash tag. No global FIFO guarantee: consumer groups distribute work and completion can be reordered. If a business rule requires strict fairness, define an admission sequence and single ordered processor per inventory bucket or explicitly accept bounded fairness trade-offs.

### Authoritative transaction and invariants

For each inventory bucket: available + active reserved + paid = total configured units, all nonnegative. For each user/activity: active reserved + paid <= 2. MySQL locks relevant rows in consistent order or performs conditional updates; inserts a unique request ID and order, updates stock/quota and writes an outbox row in one transaction. If insufficient stock or quota, record a rejection outcome and release only the matching provisional reservation. Repeated delivery reads the existing outcome; no repeated deduction. Database constraints and transactions, not the queue alone, enforce these rules.

### Queue policy

Consumer group per business purpose; XREADGROUP for new entries; XACK after successful commit; XAUTOCLAIM after a timeout longer than normal processing. Retry transient errors with bounded backoff; persistent failures go to a dead-letter stream with diagnostic metadata and a recoverable request record. Retain all unprocessed entries for every required group; trim only after safe processing/retention checks. Monitor stream lag, oldest pending age, retry count, and memory; reject admission before exceeding configured safe limits. No unbounded queue.

## 6. Synchronization and lifecycle

```mermaid
stateDiagram-v2
    [*] --> Queueing
    Queueing --> Rejected
    Queueing --> PendingPayment: MySQL order commit
    PendingPayment --> Paid: verified payment
    PendingPayment --> Expired: deadline and no accepted payment
    Paid --> TicketIssued
    Expired --> [*]
    Rejected --> [*]
    TicketIssued --> [*]
```

**Purpose:** Show how an order changes state from queueing to completion.

**How it works:** An accepted request becomes a pending payment order after MySQL commits. Verified payment leads to ticket issuance. If the payment deadline passes first, the order expires and inventory is released. Invalid requests are rejected.


- MySQL is authoritative for committed stock, quota and order status. Redis admission is provisional; Redis read projection is advisory.
- Admission immediately records provisional reservation in command Redis. Committed outcomes update the reservation journal idempotently; avoid deducting the same reservation twice. Rejected/expired requests release only matching active reservation state once.
- MySQL transaction includes outbox event; relay may publish more than once. Projection consumers reject older/duplicate versions, detect gaps and rebuild from authoritative snapshots. Never overwrite command inventory with a stale snapshot while admission is active. During reconciliation pause the affected activity, drain or classify pending requests and rebuild from MySQL plus valid outstanding reservations before reopening.
- Payment window begins at committed order creation; use server/database time. Payment and timeout use conditional state transitions on the same row. Verified payment accepted before the deadline wins if committed before expiration; delayed captured payments for expired orders are reconciled/refunded, never resurrected without stock validation. Define exact payment acceptance policy with stakeholders.
- The scheduler scans MySQL for due pending orders (a Redis sorted set is an optional accelerator); repeated expiry messages are harmless. Release inventory and quota exactly once in MySQL; emit outbox event. Ticket issuance and notification are idempotent.
- Healthy-load projection lag target is <=3 seconds (NFR-QUA-2); outages can violate it, so report degraded/stale reads and measure recovery time.

## 7. Deployment and scale

```mermaid
flowchart TD
    C[Clients] --> LB[CDN and load balancer]
    LB --> A[Stateless API replicas]
    A --> RC[(Read cache replicas)]
    A --> R[(Command Redis primary / replicas or cluster)]
    R --> W[Scalable worker pool]
    W --> DB[(MySQL primary / replica)]
    DB --> O[Outbox and expiry workers]
    O --> R
```

**Purpose:** Show how the system can handle increasing traffic.

**How it works:** The load balancer distributes requests across API replicas. Read caches, command Redis and worker pools can scale according to demand. MySQL stores confirmed data, while the outbox and expiry workers publish events. Capacity must be verified by load testing.


Assume each user submits one purchase attempt and two queries over a 20-second burst; the table uses mean arrival rates, not peak instantaneous rates. Assumed illustrative total worker throughput is 10,000 orders/s in the million-user example, subject to database tests. Actual admitted events are limited by stock and rate limits.

| Users | Purchase attempts/s | Reads/s | Deployment approach |
|---:|---:|---:|---|
| 1,000 | 50 | 100 | Single API deployment, one command Redis and MySQL; small worker pool; suitable for prototype only |
| 10,000 | 500 | 1,000 | API replicas, primary/replica Redis, more workers, load balancer, independent query cache |
| 1,000,000 | 50,000 | 100,000 | Clustered Redis, activity/bucket streams, API and worker replicas, protected MySQL capacity, waiting room/backpressure |

At 1 million users, if every attempt were admitted, 50,000 arrivals/s minus 10,000 completions/s gives 800,000 queued events after 20 seconds and 80 seconds to drain after arrivals cease. This is a conservative hypothetical upper bound, not a prediction for limited inventory. If only 20,000 one-ticket orders can be admitted, purchase messages are bounded by available stock before releases, though rejected attempts still cost CPU. Size memory using measured serialized event + Redis overhead, journal and pending metadata, replicas and headroom. Cap admission rather than let memory exhaust.

Scale API/query replicas by CPU, latency and request rate; scale worker replicas using stream lag and oldest pending age, with DB saturation as an upper limit. Prewarm and rate-limit hot events; shard by activity. A single popular activity cannot be split arbitrarily: partition disjoint inventory buckets, allocate a fixed stock budget to each and keep global user quota enforcement transactional in MySQL. Do not claim linear scaling of a hot key. Reassess feasibility after benchmarks.

## 8. Failure handling

| Failure | Response | Safety rationale |
|---|---|---|
| Worker crashes before commit | Reclaim stale pending message | No committed order; retry |
| Worker crashes after commit before XACK | Replay, find existing request outcome | No duplicate inventory change |
| Redis script/network uncertainty | Lookup request journal; reconcile, fail closed if ambiguous | No blind repeated reservation |
| Command Redis failover/loss | Pause affected admission, restore AOF/replicas, reconcile DB and surviving journal/stream | No oversell; uncommitted accepted requests may require status recovery |
| Database outage | Bounded stream buffering; stop admissions at capacity threshold | Prevent unbounded loss; no false confirmation |
| Projection outage | Retry durable events; version checks, rebuild and mark stale | Read staleness cannot authorize purchase |
| Payment timeout race | Atomic order transition and refund/reconcile late capture | No double release or late resurrection |
| WebSocket failure | Poll durable status | Notification is not authoritative |
| Poison message | Dead-letter, alert and reconcile reservation | Preserve evidence, avoid indefinite blockage |

Use command Redis noeviction, persistent AOF and replication; choose fsync/WAITAOF policy based on RPO and latency. Replication is asynchronous and failover can lose acknowledged writes; absolute accepted-message durability is not claimed. Define RPO/RTO and test recovery. Availability target 99.99% requires redundant production components and a defined measurement window; prototype cannot claim it.

## 9. SRS traceability and verification

| SRS requirement | Design realization | Acceptance test |
|---|---|---|
| FR-1.1–1.4, NFR-SEC-1/2 | Gateway JWT/token/CAPTCHA, TLS, two requests/s per endpoint | Invalid credentials, token and rate-limit tests |
| FR-2.1–2.3 | Preheated read projection, Bloom filter, local cache | Cache hits, invalid keys, hot-key load |
| FR-2.4, NFR-QUA-2 | Durable versioned projection/outbox | Duplicate/out-of-order updates; healthy lag <=3 s |
| FR-3.1–3.2 | Lua admission + XADD + journal | Concurrent last ticket, script failure and retry |
| FR-3.3, NFR-PER-2 | 202 after configured acceptance confirmation | P99 <50 ms under defined workload |
| FR-3.4–3.5, BR-1, NFR-SAF-1 | Consumer groups, conditional SQL, unique request ID and quota | Duplicate deliveries; sum(active+paid)<=stock; per-user<=2 |
| FR-3.6 | Notification + polling | Disconnect and reconnect |
| FR-4.1–4.4, BR-2 | DB expiry scheduler, state transitions and outbox | 15-minute deadline, concurrent payment/timeout, duplicate timeout |
| NFR-PER-1/3 | CQRS, partitioned Streams, autoscaled workers | 100k reads/s, 50k event ingestions/s (separate high-stock workload); overload test |
| NFR-SAF-2, NFR-QUA-1 | Bounded buffering, redundancy, fail-closed reconciliation | Kill Redis/DB/worker; measure recovery and availability |
| NFR-QUA-3 | Versioned contracts and modular processors | Change a consumer without changing producer contract |
| Section 6 GDPR | Data minimization, encryption, access/audit controls | Access-control and retention review |

All tests are proposed. Record hardware, Redis durability settings, payload size, inventory, burst duration, throughput, P99, lag, recovery and invariant violations. No performance numbers in this report represent completed tests.

## 10. Trade-offs

We accept asynchronous processing, eventual consistency, more recovery logic and constrained hot-key scalability for low-latency admission and independent scaling. Redis Streams reduces infrastructure diversity versus Kafka; if benchmarks fail, revisit ADR-0002 instead of claiming requirements are met. Preserve architecture history.
