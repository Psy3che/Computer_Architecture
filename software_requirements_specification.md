# Software Requirements Specification
## For Online Ticket Flash Sale System

Version 1.2 
Prepared by TangTangYang  
University of Debrecen
2026-12-07

## Table of Contents
* [1. Introduction](#1-introduction)
    * [1.1 Purpose](#11-purpose)
    * [1.2 Document Conventions](#12-document-conventions)
    * [1.3 Intended Audience and Reading Suggestions](#13-intended-audience-and-reading-suggestions)
    * [1.4 Product Scope](#14-product-scope)
    * [1.5 References](#15-references)
* [2. Overall Description](#2-overall-description)
    * [2.1 Product Perspective](#21-product-perspective)
    * [2.2 Product Functions](#22-product-functions)
    * [2.3 User Classes and Characteristics](#23-user-classes-and-characteristics)
    * [2.4 Operating Environment](#24-operating-environment)
    * [2.5 Design and Implementation Constraints](#25-design-and-implementation-constraints)
    * [2.6 User Documentation](#26-user-documentation)
    * [2.7 Assumptions and Dependencies](#27-assumptions-and-dependencies)
* [3. External Interface Requirements](#3-external-interface-requirements)
    * [3.1 User Interfaces](#31-user-interfaces)
    * [3.2 Hardware Interfaces](#32-hardware-interfaces)
    * [3.3 Software Interfaces](#33-software-interfaces)
    * [3.4 Communications Interfaces](#34-communications-interfaces)
* [4. System Features](#4-system-features)
    * [4.1 System Feature 1](#41-system-feature-1)
    * [4.2 System Feature 2 (and so on)](#42-system-feature-2-and-so-on)
* [5. Other Nonfunctional Requirements](#5-other-nonfunctional-requirements)
    * [5.1 Performance Requirements](#51-performance-requirements)
    * [5.2 Safety Requirements](#52-safety-requirements)
    * [5.3 Security Requirements](#53-security-requirements)
    * [5.4 Software Quality Attributes](#54-software-quality-attributes)
    * [Business Rules](#business-rules-separate-from-fr-and-nfr)
* [6. Other Requirements](#6-other-requirements)
* [Appendix A: Glossary](#appendix-a-glossary)
* [Appendix B: Analysis Models](#appendix-b-analysis-models)
* [Appendix C: To Be Determined List](#appendix-c-to-be-determined-list)
<!-- TOC -->

## Revision History

| Name | Date | Reason For Changes | Version |
|------|------|--------------------|---------|
| TangTangYang | 2026-10-26 | Initial English draft based on IEEE 830 standard | 0.1 |
| TangTangYang | 2026-11-30 | Redis Streams selection (ADR-0002); concurrency, synchronization and recovery refinements | 1.1 |
| TangTangYang | 2026-12-07 | Review feedback: Redis inventory authority, FR/NFR separation, worker recovery and sharded persistence (ADR-0003) | 1.2 |

## 1. Introduction

### 1.1 Purpose
This Software Requirements Specification (SRS) document provides a comprehensive and rigorous description of the requirements for the Online Ticket Flash Sale System. Based on the IEEE Standard 830 format, this document outlines the architectural constraints (Event-Driven Architecture and CQRS pattern), functional requirements, and non-functional quality attributes to guide software architects, developers, testers, and academic evaluators.

### 1.2 Document Conventions
- Standard Markdown formatting is applied throughout the document.
- Functional requirements are uniquely identified using the format `FR-<Category>.<ID>`.
- Non-functional requirements are identified using the format `NFR-<Category>.<ID>`.
- Architectural markers such as **[EDA]** denote asynchronous event-driven paths, and **[CQRS]** denote Command Query Responsibility Segregation paths.

### 1.3 Intended Audience and Reading Suggestions
- **Software Architects**: Focus on Section 2 (Overall Description) and Section 5 (Nonfunctional Requirements) to validate the EDA + CQRS architectural pattern selection.
- **Developers**: Refer to Section 3 (External Interfaces) and Section 4 (System Features) for module design and coding implementation.
- **QA and Test Engineers**: Utilize Section 4 and Section 5 for high-concurrency performance test cases and verification metrics.
- **Academic Evaluators**: Review Section 1 for project scope and Section 4 for core domain logic.

### 1.4 Product Scope
The Online Ticket Flash Sale System is designed to handle extreme burst traffic (e.g., hot concerts, major sports events). Its primary objective is to guarantee system availability, absolute zero over-selling, and low-latency response under massive concurrency.
- **In-Scope**:
  - User authentication and dynamic token generation.
  - High-throughput ticket inventory queries via CQRS read-side caching.
  - Asynchronous flash sale order placement and traffic peak-shaving via EDA messaging.
  - Order lifecycle management, payment integration, and automatic stock release for unpaid orders.
- **Out-of-Scope**:
  - Physical hardware ticket printer integration.
  - Implementation of third-party banking payment gateways (standard API integration only).

### 1.5 References
1. IEEE Std 830-1998, *IEEE Recommended Practice for Software Requirements Specifications*.
2. Architecture Decision Records (ADR) Standard Repository format: https://github.com/architecture-decision-record/architecture-decision-record
3. Martin Fowler, *Event-Driven Architecture*, https://martinfowler.com/articles/201701-event-driven.html
4. Martin Fowler, *CQRS Pattern*, https://martinfowler.com/bliki/CQRS.html
5. Redis Streams documentation: https://redis.io/docs/latest/develop/data-types/streams/
6. [ADR-0002: Message broker selection](ADR-0002-message-broker-selection.md)
7. [ADR-0003: Redis inventory authority and sharded persistence](ADR-0003-redis-inventory-authority.md)

---

## 2. Overall Description

### 2.1 Product Perspective
The system is a greenfield distributed application built to replace traditional monolithic synchronous architectures that fail under flash-sale traffic spikes. It adopts an **Event-Driven Architecture (EDA)** as its primary paradigm, coupled with **Command Query Responsibility Segregation (CQRS)**:
- **Read Path**: User ticket browsing and inventory checks are served directly by edge CDN and Redis cache clusters, bypassing the primary database to ensure extreme throughput and low latency.
- **Write Path**: A routed Redis inventory shard authorizes stock and quota and records a versioned event. Workers progress order states and asynchronously persist events to routed MySQL shards. SQL is not a second inventory authorization gate.

### 2.2 Product Functions
1. Authenticate users and verify flash-sale eligibility.
2. Browse event details and ticket availability.
3. Submit purchases and receive an acceptance, rejection or recoverable status.
4. Reserve tickets and enforce purchase quotas without overselling.
5. Create orders, accept verified payments, issue tickets and release expired reservations.
6. Notify users of outcomes and allow status lookup.

### 2.3 User Characteristics
1. **General End-Users**: Representing over 99% of traffic, accessing the system simultaneously at flash-sale launch with strict expectations for low response latency.
2. **System Administrators**: Responsible for event configuration, inventory pre-heating, and monitoring system parameters.
3. **DevOps Engineers**: Monitor message queue backlog, cache hit rates, and database CPU loads.

### 2.4 Operating Environment
- **Operating System**: Linux (Ubuntu Server 22.04 LTS / RHEL 9)
- **Containerization & Orchestration**: Docker, Kubernetes (k8s)
- **Inventory Authority**: Redis 7.2+ primary/replica shards with protected stock, quota and order state; separate Redis read-cache tier
- **Messaging Middleware**: Redis Streams (Redis 7.2+, persistent command-side deployment)
- **Persistence Database**: MySQL 8.0 (routed persistence shards with replication)
- **Network Environment**: HTTP/2, WebSocket, CDN edge nodes

### 2.5 Design and Implementation Constraints
1. **Architecture:** EDA broker topology and CQRS; Redis is the live inventory authority, MySQL is asynchronous durable persistence and recovery evidence (ADR-0003).
2. **Atomicity:** Deterministic user/activity routing places stock, quota, request journal, order state and stream keys in the same Redis hash slot; Lua isolates state changes. Inventory allocations are disjoint.
3. **Durability:** Protected Redis uses AOF, replicas, noeviction and a bounded durability confirmation policy. Ownership changes freeze affected shards until safe recovery is proven. Read cache is non-authoritative.
4. **Messaging:** Redis Streams consumer groups, explicit registration, finite read/operation deadlines, pending recovery and acknowledgement only after a durable result. MySQL writes are routed, idempotent and rate bounded.
5. **Security:** JWT, randomized sale tokens, CAPTCHA, rate limiting, TLS and access control. See the architecture design for technology-specific mechanisms.

### 2.6 User Documentation
1. *System Integration and API Specification Manual*
2. *Flash Sale Event Configuration and Pre-heating Guide*
3. *High-Concurrency Emergency Incident Response and Queue Backlog Troubleshooting Handbook*

### 2.7 Assumptions and Dependencies
1. Assumes client network stability and that CDN nodes successfully intercept over 80% of static asset traffic.
2. Relies on the reliability and high availability of third-party payment gateway webhooks.

---

## 3. External Interface Requirements

### 3.1 User Interfaces
1. **Pre-sale Waiting Interface**: Features a countdown timer with the purchase button disabled until sale ignition.
2. **Queue Processing Interface**: Displays animated WebSocket/polling status updates reading "Queueing in progress".
3. **Order Payment Interface**: Displays an order payment countdown (15 minutes) and payment QR code.

### 3.2 Hardware Interfaces
The system is a pure software distributed architecture with no dedicated hardware interface requirements, running on standard x86_64 or ARM64 cloud infrastructure.

### 3.3 Software Interfaces
1. **Redis API**: Executing Lua scripts for atomic in-memory stock management and cache queries.
2. **Redis Streams API (XGROUP CREATE, XGROUP CREATECONSUMER, XADD, XREADGROUP, XPENDING, XACK, XAUTOCLAIM)**: Publishing and subscribing to `TicketPurchaseEvent` streams.
3. **Third-Party Payment API**: RESTful over HTTPS for payment status transactions.

### 3.4 Communications Interfaces
1. Client-Server Communication: Mandatory HTTPS with TLS 1.3 encryption.
2. Real-time Notifications: WebSocket full-duplex persistent connections for queue results.
3. Internal Inter-service Communication: gRPC/TCP protocols for high-performance serialization.

---

## 4. System Features

### 4.1 System Feature 1
**System Feature 1: User Authentication and Flash Sale Eligibility Verification**  
**Priority**: High  
**Description**: Ensure request legitimacy and intercept malicious scripts or unauthenticated traffic.  
**Functional Requirements**:
- **FR-1.1**: The system shall authenticate users and verify their identity before protected operations.
- **FR-1.2**: The system shall issue and validate randomized sale access tokens before purchase.
- **FR-1.3**: The system shall reject or throttle requests that exceed the configured user or IP limit.
- **FR-1.4**: The system shall present and validate CAPTCHA challenges when abuse controls require them.

### 4.2 System Feature 2 (and so on)

**System Feature 2: Ticket Inquiry and Availability**  
**Priority**: High  
**Description**: Allow users to browse events and view availability and status.  
**Functional Requirements**:
- **FR-2.1**: The system shall display published event details and available ticket quantities to users.
- **FR-2.2**: The system shall reject queries for invalid or unknown event identifiers.
- **FR-2.3**: The system shall allow users to repeatedly query popular events and their current purchase status.
- **FR-2.4**: The system shall update displayed availability after inventory changes and recover missing updates.

**System Feature 3: Purchase Authorization and Asynchronous Order Placement**  
**Priority**: High  
**Description**: Authorize eligible purchases, record reservations and process orders asynchronously.  
**Functional Requirements**:
- **FR-3.1**: The system shall check sale eligibility, request identity, quantity, available inventory and user quota before authorizing a reservation.
- **FR-3.2**: The system shall record each authorized reservation and a corresponding processing event; uncertain outcomes shall be recoverable using the same request ID.
- **FR-3.3**: The system shall return an acceptance with request ID and Queueing status only after configured durability confirmation, a rejection for ineligible requests, or a recoverable status if the outcome is uncertain. Queueing is not a payable order.
- **FR-3.4**: The system shall process accepted reservations asynchronously, create payable orders, persist state changes and recover interrupted processing.
- **FR-3.5**: The system shall recognize repeated logical requests using a unique request ID and return the existing outcome without creating duplicate reservations or orders; it shall enforce BR-1.
- **FR-3.6**: The system shall notify users of purchase outcomes and allow status lookup when notification delivery fails.

**System Feature 4: Order Lifecycle Management and Automatic Stock Release**  
**Priority**: Medium  
**Description**: Automatically cancel unpaid orders and rollback inventory after expiration.  
**Functional Requirements**:
- **FR-4.1**: The system shall create a pending payment order from an authorized reservation and start a 15-minute countdown when that order is created.
- **FR-4.2**: The system shall verify payment and transition an eligible order to Paid, then issue an electronic ticket once.
- **FR-4.3**: The system shall identify pending orders at or after their 15-minute deadline and initiate expiry processing.
- **FR-4.4**: The system shall cancel eligible unpaid orders, release their stock and quota once, and resolve competing payment and expiry requests. Late captured payments for expired orders shall be reconciled or refunded.

---

## 5. Other Nonfunctional Requirements

### 5.1 Performance Requirements
- **NFR-PER-1 (Throughput)**: The read path must support peak traffic of no less than $100,000 \text{ QPS}$; the write path must support burst event ingestion of no less than $50,000 \text{ TPS}$.
- **NFR-PER-2 (Latency)**: The 99th percentile ($P_{99}$) response time for purchase API request ingestion and event queue publishing must be under $50 \text{ ms}$.
- **NFR-PER-3 (Scalability)**: Message queue consumer workers must support dynamic horizontal scaling (HPA) based on queue backlog metrics.

### 5.2 Safety Requirements
- **NFR-SAF-1 (Zero Over-selling)**: For every event and inventory bucket, authorized active reservations (including Queueing and PendingPayment) plus paid ticket quantities must never exceed the allocated inventory; quantities must remain nonnegative. This is a safety invariant, not a measured result.
- **NFR-SAF-2 (Fault Isolation)**: Temporary persistence outages shall not block Redis authorization while verified stock integrity, durability and safe bounded capacity remain. Freeze affected shards when ownership or state is uncertain; resume only after proven reconciliation.

### 5.3 Security Requirements
- **NFR-SEC-1 (Data Transmission Security)**: All external API communications must enforce TLS 1.3 protocol encryption.
- **NFR-SEC-2 (Anti-Scraping Protection)**: The system must enforce API rate limiting, restricting single users to a maximum of 2 requests per second per endpoint.

### 5.4 Software Quality Attributes
- **NFR-QUA-1 (Availability)**: Overall system availability during flash sale peaks must be no less than $99.99\%$.
- **NFR-QUA-2 (Consistency)**: Under the specified healthy-load test, authorized durable inventory changes must reach the CQRS read projection within $3\text{ seconds}$.
- **NFR-QUA-3 (Maintainability)**: Core components must be fully decoupled via messaging middleware, ensuring storage layer or business logic modifications do not impact event producers.

## Business Rules (separate from FR and NFR)
- **BR-1 (Purchase Quota)**: A single verified user may hold at most 2 tickets per event across active reservations and paid tickets; cancelled or expired reservations release quota.
- **BR-2 (Payment Timeout)**: Ticket reservation locking duration is set to 15 minutes post-order creation, after which unpaid orders are automatically closed and resources released.

---

## 6. Other Requirements
- **Compliance**: Personally Identifiable Information (PII) collected by the system (such as ID numbers and phone numbers) must comply with GDPR and national data security regulations, utilizing masked storage and encrypted transmission.

---

## Appendix A: Glossary

| Term | Acronym | Definition |
| :--- | :--- | :--- |
| Event-Driven Architecture | EDA | An architectural pattern centered around the production, detection, consumption, and reactive processing of events. |
| Command Query Responsibility Segregation | CQRS | An architectural pattern separating data read operations from mutation write operations into distinct models. |
| Software Requirements Specification | SRS | Software Requirements Specification document. |
| Architecture Decision Record | ADR | Document capturing critical architectural decisions and rationales. |
| Quality of Service | QoS | Service quality metrics and performance standards. |

---

## Appendix B: Analysis Models

### CQRS Read/Write Flow Architecture Diagram

```mermaid
flowchart TD
 U[Clients] --> G[API Gateway]
 G -->|Query| Q[Query Service]
 Q --> C[(Read Cache)]
 G -->|Purchase| R[Inventory Router]
 R --> A[Redis Lua: authorize stock and quota]
 A --> S[(Same-slot Redis Streams)]
 S --> L[Order Lifecycle Workers]
 L --> A
 S --> P[Persistence Workers]
 P --> DB[Database Router]
 DB --> M[(MySQL Shards)]
 S --> V[Projection and Notification Workers]
 V --> C
```

**Purpose:** Show how queries and purchase authorization follow separate paths.

**How it works:** Redis authorizes stock and records events; lifecycle workers create orders, persistence workers archive them to MySQL shards and projection workers refresh the read cache.



See [Software Architecture Design](software_architecture_design.md) for deployment, failure handling and the full traceability matrix.

## Appendix C: To Be Determined List

- Benchmark hardware, request mix, burst window, durability policy and test duration.
- Availability measurement window and recovery point/time objectives (RPO/RTO).
- Exact fairness policy across admission shards; global FIFO is not promised.
- Confirm quota and payment acceptance policy with stakeholders; define shard allocation, fencing, durability policy, queue budgets and recovery evidence before production.
- Validate 100,000 read QPS, 50,000 event TPS, P99 <50 ms and healthy projection lag <=3 s; these remain targets, not observed measurements.
