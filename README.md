# Online Ticket Flash Sale System

Current architecture: **EDA (broker topology) + CQRS + Redis Streams + Redis Lua + MySQL**.

## Current submission documents

- [Software Requirements Specification v1.1](software_requirements_specification.md)
- [ADR-0002 — Redis Streams selection](ADR-0002-message-broker-selection.md)
- [Software Architecture Design v1.1](software_architecture_design.md) — diagrams, concurrency, synchronization, scale, failures and SRS traceability.
- [Architecture Defense](architecture_defense.md) — presentation script and exam Q&A.

## Historical documents

- [ADR-0001 — original pattern selection](ADR-0001-architectural-pattern-selection.md): retained unchanged. ADR-0002 supersedes only its broker choice.
- [Original presentation PDF](Online_Ticket_Booking_Architecture.pdf) and [PPTX](Online_Ticket_Booking_Architecture.pptx): historical Kafka-era slides; do not use as the current design without revision.

The repository documents a proposed architecture, not verified implementation results. Performance targets remain subject to testing.

## Documentation website

Astro Starlight documentation (Requirements, Architecture, Diagrams, Decision Records, Exam Defense), inspired by the University of Debrecen GreenGrant reference site's organization. C4 diagrams are generated using LikeC4. The build synchronizes the root Markdown documents, so they remain the source of truth.

```bash
npm install
npm run dev
npm run build
```

GitHub Pages intended URL: https://psy3che.github.io/Computer_Architecture/ (requires Pages configured for GitHub Actions and successful deployment).
