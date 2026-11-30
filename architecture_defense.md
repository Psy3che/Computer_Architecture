# Architecture Defense — Exam Preparation

**Current baseline:** EDA (broker topology) + CQRS + Redis Streams + MySQL. See [SRS](software_requirements_specification.md), [ADR-0002](ADR-0002-message-broker-selection.md) and [full design](software_architecture_design.md).

## 1. Suggested presentation flow

1. Explain flash-sale problem and SRS safety/performance goals.
2. Identify EDA and CQRS; explain their distinct responsibilities.
3. Present the component and deployment diagrams from the design.
4. Demonstrate two buyers competing for the final ticket and a duplicate event.
5. Explain data synchronization and payment/expiry race.
6. Compare 1,000, 10,000 and 1,000,000 users with explicit assumptions.
7. Defend lightweight broker selection and acknowledge trade-offs and unverified targets.

## 2. Oral script

Our system sells limited tickets during sudden traffic spikes. The most important requirement is not merely speed: the number of active reservations and paid tickets must never exceed inventory, as stated in NFR-SAF-1.

We selected Event-Driven Architecture with broker-style event channels and CQRS. CQRS separates queries from commands, allowing the read cache and order-processing path to scale independently. EDA decouples purchase admission from order persistence. Following classroom feedback, ADR-0002 replaces Kafka with Redis Streams while preserving ADR-0001 as history. Redis is already part of our inventory design, so this avoids introducing another broker technology.

For concurrency, Redis Lua coordinates provisional reservation and event append. If two users compete for the last ticket, only one should reserve it in normal operation. However, the final guarantee comes from MySQL conditional updates, transaction boundaries and unique request IDs. We acknowledge stream messages only after commit, and reclaim pending work when a consumer fails.

For synchronization, committed state changes produce transactional outbox events. Versioned consumers update the read projection and reconcile provisional inventory. Reads may temporarily be stale, but commands revalidate stock. Payments and expiration compete through atomic state transitions; repeated timeout messages cannot release stock twice.

For scalability, assume one purchase attempt and two reads per user during twenty seconds. At one thousand users, we expect fifty purchase attempts and one hundred reads per second. At ten thousand, five hundred and one thousand. At one million, fifty thousand and one hundred thousand. These are workload calculations, not measured system capacity. We scale APIs, cache and consumers independently, shard inventory and streams, and use admission control when resources saturate.

Our priority is to protect correctness even when it means temporarily rejecting requests. We will verify latency, throughput, data lag and recovery through load and failure tests rather than claiming the targets are already achieved.

## 3. Defense questions / answers

| Question | Answer |
|---|---|
| Why EDA and CQRS? | EDA absorbs bursts asynchronously; CQRS separates read/write responsibilities. SRS FR-2 and FR-3, NFR-PER-1. |
| Why not Kafka? | Redis Streams reuses existing infrastructure and enables local coordination; it has memory and durability trade-offs. ADR-0002. |
| What if one million users arrive? | Estimate request rates with an explicit 20-second window, scale APIs/cache/worker groups, shard by activity and protect DB capacity through backpressure. No benchmark claim. NFR-PER-1/3. |
| Is the queue FIFO? | Entries are ordered within a stream, but parallel completion is not FIFO. Use business-level ordering only where required. FR-3.4. |
| How do you prevent overselling? | Lua pre-reservation plus final conditional MySQL stock/quota transaction. NFR-SAF-1, BR-1. |
| How do you synchronize data? | MySQL outbox, versioned events, idempotent projections, reconciliation; healthy lag target 3 s. FR-2.4, NFR-QUA-2. |
| What if a consumer crashes? | XAUTOCLAIM reassigns stale pending entries; XACK after commit; repeated request ID returns existing result. FR-3.4/5. |
| What if Redis crashes? | Pause admissions, recover persisted data and reconcile with MySQL before reopening. Acknowledged message loss is possible with asynchronous replication. NFR-SAF-1/2. |
| What if payment and timeout occur together? | Conditional state transitions on the same order row; refund/reconcile late captured payments. FR-4.1–4.4. |
| What are your weaknesses? | Hot shards, memory cost, durability/latency trade-off, eventual consistency, more complex failure tests. |
| Have you reached 50k TPS? | No claim without benchmark. It is an SRS target, with a test plan and capacity model. |

## 4. Chinese study notes

- EDA 是异步事件架构；CQRS 是命令查询职责分离；Redis Streams 是技术选型，不是独立架构风格。
- Redis Lua 负责预扣，MySQL 事务负责最终库存与限购正确性，队列本身不能防止超卖。
- 同一 Stream 的消息有顺序，但多个 Worker 的完成顺序不一定一致；幂等不能省略。
- 数据同步用事务 Outbox 和版本号；异常恢复必须暂停受影响的购票活动并核对库存。
- 千人、万人、百万人分别是负载场景，不是实测吞吐量。明确20秒假设，答辩时引用 SRS 编号。
- 保留 ADR-0001 作为历史记录，ADR-0002 仅修改消息中间件选择。
