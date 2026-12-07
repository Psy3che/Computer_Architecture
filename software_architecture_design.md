# Online Ticket Flash Sale System — Software Architecture Design

**Version:** 1.2 | **Status:** Proposed design; implementation and benchmarks pending  
**Baseline:** [SRS v1.2](software_requirements_specification.md), [ADR-0001](ADR-0001-architectural-pattern-selection.md), [ADR-0002](ADR-0002-message-broker-selection.md), [ADR-0003](ADR-0003-redis-inventory-authority.md).

## 1. Architecture drivers and scope

Support browsing, eligibility, purchases, payment, expiration, ticket issuance and status notification. Protect stock and quota while absorbing burst traffic. Review feedback motivates moving final inventory authorization off MySQL, defining worker recovery and routing persistence writes across database shards.

## 2. Patterns and responsibilities

| Pattern | Role |
| --- | --- |
| EDA (broker topology) | Redis Streams decouples lifecycle, persistence, projection and notification |
| CQRS | Advisory read model separate from authoritative Redis command model |
| Producer–consumer / queue-based load leveling | Bounded asynchronous work |
| Cache-aside | Preheated read caches and bounded authoritative snapshot refill |
| Atomic state transition and event journal | Same-slot Lua mutation and stream append; partial-error reconciliation |
| Idempotent consumer | Stable request/event/payment IDs and version checks |
| Sharding and routing | Disjoint inventory buckets, stable database ownership |

EDA and CQRS remain the architectural patterns. Redis Streams is a technology. The previous MySQL outbox is no longer the origin of inventory events; same-slot Redis journal and stream are the source. MySQL may use a local outbox for its own archival operations only.

## 3. Logical view

```mermaid
flowchart TD
 U[Users] --> G[CDN and API Gateway]
 G -->|GET| Q[Query API]
 Q --> RC[(Read Redis and Local Cache)]
 Q -. Bounded snapshot refill .-> R[Inventory Router]
 G -->|POST| R
 F[Shard Ownership and Recovery Control] -. Fence and enable .-> A
 R --> A
 subgraph CMD[Protected Redis Inventory Shard]
 A[Lua Authorization and State Transition] --> I[(Stock, Quota, Orders, Journal)]
 A --> S[(Redis Streams)]
 end
 S --> L[Order Lifecycle Workers]
 L --> A
 PG[Payment Provider] --> H[Verified Webhook Handler]
 H --> R
 T[Expiry Scheduler] --> R
 S --> P[Persistence Workers]
 P --> DR[Database Router]
 DR --> DB[(MySQL Shards)]
 S --> V[Projection Workers]
 V --> RC
 S --> N[Notification and Ticket Workers]
 N --> U
 P -. Durable quarantine .-> DL[(Dead Letter Records)]
 DB -. Offline recovery evidence .-> F
```

**Purpose:** Show the new inventory authorization and persistence boundaries.

**How it works:** The router selects a Redis inventory shard. Lua authorizes stock and records an event. Independent workers progress orders, archive events to routed MySQL shards, refresh read caches and notify buyers.

 
| Component | Responsibility |
| --- | --- |
| API Gateway | JWT, sale token, CAPTCHA, rate limits, TLS |
| Query API | Cached availability, event and status lookup; stale indication |
| Inventory Router | Fixed user/activity bucket mapping and active ownership epoch |
| Redis inventory shard | Authoritative stock, quota, request journal, order states, versioned stream |
| Lifecycle worker | Consume authorization event and create pending order in Redis |
| Payment webhook / expiry scheduler | Verify payments and submit conditional state transitions to the owning shard |
| Persistence worker / DB router | Durable idempotent append and snapshot write to MySQL owner shard |
| Projection worker | Update advisory cache from versioned authorized events |
| Notification and ticket worker | Idempotent notification/issuance after durable state transition |
| Recovery control | Freeze, fence, reconcile and explicitly reopen verified inventory only |

API contracts: GET /events/{id}/availability; POST /purchases (requestId, activityId, quantity); GET /purchases/{requestId}; POST /payments/webhook (verified signature). Events contain eventId, requestId, activityId, bucketId, epoch, orderId, eventType, quantity, version, occurredAt and schemaVersion. Never include raw payment credentials.

## 4. Inventory allocation, ownership and authorization

Before sale opening, allocate disjoint ticket budgets to buckets. For example, 10,000 tickets across four buckets means 2,500 each, not 10,000 copies. Route a verified user/activity pair deterministically to one fixed bucket for the sale epoch. Its stock, quota, request journal, order and stream keys share a Redis hash tag. Do not redirect a sold-out user to another bucket, since that could bypass the quota. Rebalance only after freezing affected buckets, fencing prior owners and proving stock and quota accounting.

Within a bucket: available + active reserved + paid = allocated stock, all nonnegative. Across an event, allocated budgets sum to total configured stock. For each user/activity, active reserved + paid <= 2. Active includes Queueing and PendingPayment. Lua checks current epoch, eligibility, request ID, stock, quota and capacity before updating and appending an event. Lua isolates the operation but does not roll back earlier writes on runtime error: prevalidate keys/types, record intent, classify uncertain outcomes and reconcile. The SQL archive does not repeat the stock authorization.

Use protected Redis AOF, replicas and noeviction. A bounded same-connection durability check (e.g. WAITAOF on 7.2+) follows Lua, outside the script. Return 202 only after configured confirmation; otherwise return recoverable uncertainty. Consumers must not act on visible-but-unconfirmed entries: verify active epoch and a durability barrier covering the entry before progressing state or emitting external effects. A barrier write on the same primary followed by WAITAOF can cover a batch of earlier writes. This is a risk reduction, not a strong-consistency guarantee.

## 5. Concurrency and worker lifecycle

### Last ticket

```mermaid
sequenceDiagram
 participant A as Buyer A
 participant B as Buyer B
 participant R as Redis Inventory Shard
 participant L as Lifecycle Worker
 participant P as Persistence Worker
 participant D as MySQL Shard
 A->>R: Purchase 1 ticket
 B->>R: Purchase 1 ticket
 R->>R: Lua authorizes A and records event
 R-->>A: 202 Queueing after durability check
 R-->>B: Sold out
 L->>R: XREADGROUP
 L->>R: Create pending order atomically and emit event
 R-->>L: Transition confirmed after durability check
 L->>R: XACK lifecycle group
 P->>R: XREADGROUP persistence group
 P->>D: Idempotent event and order snapshot write
 D-->>P: Commit
 P->>R: XACK persistence group
```

**Purpose:** Show how two buyers compete for the final ticket and how the independent worker groups acknowledge work.

**How it works:** Redis authorizes one reservation and rejects the other. The lifecycle worker creates a payable order in Redis. The persistence worker archives events in MySQL and acknowledges only after commit; MySQL never decides whether stock was available.


The persistence group consumes both authorization and later state events, even if delivery order differs. The diagram shows one representative archive write. A repeated request returns the existing result. A repeated event cannot deduct inventory again.

### Worker lifecycle

```mermaid
flowchart TD
 A[Worker Starts] --> B[Ensure Consumer Group Exists]
 B --> C[Register Unique Consumer ID]
 C --> D[Bounded XREADGROUP on dedicated connection]
 D --> E{Message received?}
 E -->|No or timeout| F[Check Pending and XAUTOCLAIM]
 F --> G{Recovered message?}
 G -->|No| D
 G -->|Yes| H[Verify epoch and durability]
 E -->|Yes| H
 H --> I[Process idempotently with operation deadline]
 I --> J{Durable result recorded?}
 J -->|Yes| K[XACK this group]
 K --> D
 J -->|No| L[Bounded retry and backoff]
 L --> M{Retry exhausted?}
 M -->|No| I
 M -->|Yes| N[Durable quarantine and alert]
 N --> O{Quarantine confirmed?}
 O -->|Yes| K
 O -->|No| P[Leave pending and pause affected work]
 P --> F
```

**Purpose:** Show worker registration, bounded consumption, acknowledgement and pending recovery.

**How it works:** Workers register in their consumer group, read with a finite timeout, reclaim idle pending entries and apply idempotent operations. They acknowledge only a durable outcome; exhausted failures are quarantined and unresolved obligations remain tracked.


Create each required consumer group before traffic (XGROUP CREATE with starting ID 0 for existing retained history, handle BUSYGROUP), register unique workers with XGROUP CREATECONSUMER. Use XREADGROUP GROUP ... COUNT ... BLOCK 2000 STREAMS ... > on a dedicated connection; 2 seconds is an illustrative read timeout, not a processing deadline. Schedule XPENDING/XAUTOCLAIM independently of new messages, with a claim threshold above normal processing time and a cursor scan; use bounded SQL/Redis operation deadlines, health checks, retry backoff and circuit breakers. Do not use NOACK. Per-group XACK follows the durable state transition, SQL commit or durable quarantine record; do not discard an unresolved reservation. Retention and trimming depend on all required groups and recovery checkpoints, not merely stream length. Global FIFO completion is not guaranteed.

## 6. Synchronization and lifecycle

```mermaid
stateDiagram-v2
 [*] --> Queueing: Redis authorizes reservation
 [*] --> Rejected: Ineligible or sold out
 Queueing --> PendingPayment: Lifecycle worker creates order in Redis
 Queueing --> Rejected: Controlled cancellation and release
 PendingPayment --> Paid: Verified payment accepted before deadline
 PendingPayment --> Expired: Deadline reached and unpaid
 Paid --> TicketIssued: Idempotent issuance
 Rejected --> [*]
 Expired --> [*]
 TicketIssued --> [*]
```

**Purpose:** Show order states and which operations change them.

**How it works:** Redis authorization creates Queueing. A lifecycle worker creates a PendingPayment order and starts the 15-minute deadline. Verified payment or expiry wins a conditional Redis transition. Ticket issuance and stock release are idempotent.


```mermaid
flowchart TD
 A[Redis Lua: stock 100 to 99] --> S[(Versioned Redis Stream)]
 S --> C[Projection Worker]
 C --> R[(Read Cache: 99)]
 S --> P[Persistence Worker]
 P --> DB[Database Router]
 DB --> D[(MySQL Shard: event and snapshot)]
 D --> ACK[XACK after commit]
```

**Purpose:** Show how one authoritative inventory change reaches both the read cache and persistent storage.

**How it works:** Redis commits the live change and emits a versioned event. Independent consumers update the cache and archive to MySQL; persistence acknowledges after SQL commit.


MySQL keeps event history and versioned snapshots, not a competing live stock counter. Persist events by unique event ID and update latest snapshots only for newer versions. Track gaps and replay; do not mark a checkpoint complete past missing events. Read projections reject stale versions, aggregate bucket snapshots without claiming globally atomic reads, and rebuild from verified Redis authority when needed. The healthy-load projection target is three seconds (NFR-QUA-2).

Use server time for the 15-minute window starting at Redis pending order creation. Durable per-shard deadline indexes plus periodic scans schedule expiry; Queueing reservations also need controlled cancellation/recovery if processing stalls. Payment and expiry use conditional Lua on the same order key; payment receipts and issuance use stable IDs. Late captured payments for expired orders are refunded/reconciled, not resurrected. Never release inventory twice.

## 7. Deployment and scale

```mermaid
flowchart TD
 U[Clients] --> LB[CDN and Load Balancer]
 LB --> Q[Query API Replicas]
 LB --> C[Command API Replicas]
 Q --> RC[(Read Cache Tier)]
 C --> R[Deterministic Inventory Router]
 R --> S1[(Redis Shard A: stock and stream)]
 R --> S2[(Redis Shard B: stock and stream)]
 R --> SN[(Redis Shard N: stock and stream)]
 S1 --> W[Worker Pools]
 S2 --> W
 SN --> W
 W --> DR[Database Router]
 DR --> D1[(MySQL Shard A)]
 DR --> D2[(MySQL Shard B)]
 DR --> DN[(MySQL Shard N)]
```

**Purpose:** Show independent scaling of Redis authorization and MySQL persistence.

**How it works:** The gateway distributes requests to stateless APIs. A deterministic router selects an inventory shard; worker pools persist events through a database router into independent MySQL shards.


Assume one purchase attempt and two queries per user over twenty seconds; rates are averages, not measured throughput.

| Users | Purchase attempts/s | Reads/s | Deployment |
| ---: | ---: | ---: | --- |
| 1,000 | 50 | 100 | Small API deployment, one protected command shard, separate cache, small lifecycle/persistence pools |
| 10,000 | 500 | 1,000 | API replicas, Redis replicas and multiple workers; add independent buckets and DB shards as measured |
| 1,000,000 | 50,000 | 100,000 | Partitioned Redis authority and streams, independent API/worker pools, routed MySQL shards, waiting room and bounded admission |

Do not equate attempted purchases with admitted events or SQL writes. Each order generates multiple state events. Illustrative arithmetic only: if 50,000 purchase events/s arrive for 20 s and a downstream stage drains 10,000/s, backlog grows by 800,000 and drains in 80 s without new arrivals. This ignores additional events and assumes high stock; production cap may reject earlier. Size memory from measured event bytes, metadata, versions, pending entries, retention and replication.

Route database writes by bucket/order ownership (stable mapping, no dual-write migration without a fenced protocol). Use bounded connections, per-shard concurrency, small transaction batches and lag/CPU/latency monitoring. Scale lifecycle and persistence pools separately; increase workers only while their downstream capacity permits. Use read replicas for archival/reporting, never live authorization. Enforce queue/memory/oldest-age limits and admission backpressure. Sharding does not eliminate single hot bucket limits.

## 8. Failure, durability and inventory authenticity

| Failure | Response |
| --- | --- |
| Worker crashes before durable result | Reclaim stale pending message and retry |
| Worker crashes after result before XACK | Replay idempotently; no duplicate mutation or archive |
| Redis uncertain script or network outcome | Lookup original request journal; freeze if ambiguous |
| Redis ownership change or failover | Disable routing, fence previous writer, verify journal and checkpoint completeness before explicit reopen |
| Missing authorization history | Quarantine entire affected allocation or provably bounded uncertain units; never sell them based on stale SQL |
| MySQL shard outage | Buffer within safe limits, apply backpressure; isolate affected persistence shard |
| Projection lag | Mark stale, retry or rebuild from authoritative versions |
| Payment and expiry race | Same-slot conditional transition; late capture refund/reconciliation |
| Poison event | Durable quarantine, alert and reconcile; do not lose obligation |

Redis replication is asynchronous; AOF and WAITAOF reduce loss risk but are not consensus. A new primary must not automatically become an authorized seller. A durable ownership/epoch control plane disables routing, prevents direct unauthorized access and proves the old writer fenced before enabling a new writer. If a network partition prevents fencing or complete recovery, stop affected sales. Restore from trusted allocation manifest, complete Redis journal/stream and MySQL event/checkpoint evidence. Never assume a lagging SQL snapshot contains all accepted purchases. Verify every outstanding reservation, paid ticket, request ID, quota and version. If evidence is incomplete, quarantine and resolve with operators; availability is sacrificed rather than risking overselling. Define and test fencing, RPO/RTO and durability before production; consider consensus-backed storage if the required fault model cannot be met.

## 9. SRS traceability

| SRS requirement | Design realization | Acceptance test |
| --- | --- | --- |
| FR-1.1–1.4, NFR-SEC-1/2 | Gateway security and abuse controls | Invalid identity/token, throttling |
| FR-2.1–2.4, NFR-QUA-2 | Separate read cache, versioned projections | Hot-key load, duplicate/reordered events, lag <=3 s |
| FR-3.1–3.3, NFR-PER-2 | Same-slot authority, stable IDs, bounded durability | Last ticket, uncertainty, P99 <50 ms |
| FR-3.4–3.5, BR-1, NFR-SAF-1 | Worker groups, idempotency, fixed quota routing | Replay, cross-route quota, invariant checks |
| FR-3.6 | Notification and polling | Disconnect recovery |
| FR-4.1–4.4, BR-2 | Redis order state/deadline and conditional transitions | Payment/expiry race and duplicate release |
| NFR-PER-1/3 | CQRS, sharded authority/persistence, autoscaling | 100k reads/s and 50k accepted event ingestions/s high-stock test |
| NFR-SAF-2, NFR-QUA-1 | Bounded buffer, fencing, recovery | Fault injection and availability measurement |
| NFR-QUA-3 | Versioned contracts and modular consumers | Contract compatibility |
| Section 6 | Access control, minimization, encryption | Security and retention review |

## 10. Validation and trade-offs

See [Load Testing Plan](load_testing_plan.md). No measured performance is claimed. Redis authority removes the per-order SQL inventory gate but increases correctness and recovery responsibilities. Sharding may create stranded stock. The design accepts asynchronous archival, bounded admission and temporary unavailability under uncertainty to protect the inventory invariant.
