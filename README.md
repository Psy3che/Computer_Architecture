# Online Ticket Flash Sale System

Current architecture v1.2: **EDA (broker topology) + CQRS + Redis Streams + Redis inventory authority + routed MySQL persistence**.

## Current submission documents

- [SRS v1.2](software_requirements_specification.md)
- [ADR-0003 — Redis Inventory Authority and Sharded Persistence](ADR-0003-redis-inventory-authority.md)
- [Software Architecture Design v1.2](software_architecture_design.md)
- [Load Testing Plan](load_testing_plan.md)

## Historical decisions

- [ADR-0001](ADR-0001-architectural-pattern-selection.md) — original pattern selection.
- [ADR-0002](ADR-0002-message-broker-selection.md) — Redis Streams selection; inventory authority and persistence boundary superseded by ADR-0003.
- Original PDF/PPTX are historical Kafka-era slides, not the current design.

## Documentation website

[Project website](https://psy3che.github.io/Computer_Architecture/) · [Scalability, Synchronization and Concurrency](https://psy3che.github.io/Computer_Architecture/architecture/scalability-and-consistency/)

Astro Starlight and LikeC4. Build using `npm install` and `npm run build`. This is a proposed architecture, not verified implementation results. The 100k read QPS, 50k event TPS and safety targets require tests.
