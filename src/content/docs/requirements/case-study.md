---
title: Case Study
description: Online Ticket Flash Sale System scenario
---
## Problem

Popular concerts and sporting events can attract a burst of simultaneous buyers competing for limited inventory. The system must remain responsive without selling more tickets than are available.

## Stakeholders

| Stakeholder | Responsibilities |
| --- | --- |
| Ticket buyer | Browse events, request tickets, pay, track order status |
| Administrator / organizer | Configure flash sales, stock, price and sale windows |
| System operator | Monitor queue lag, capacity, availability and recovery |
| Payment gateway | Process payment and report verified payment outcomes |

## Scope

Users authenticate, query availability, submit purchase requests, receive queue status, pay within fifteen minutes and receive tickets. Unpaid orders expire and release inventory. Each verified user may purchase up to two tickets per event.

## Main architectural challenge

Many buyers may see the same cached inventory, but only authoritative Redis shard operations may authorize reservations. Read scaling must not compromise correctness. Redis Streams replaces Kafka; ADR-0003 makes Redis the live inventory authority and MySQL the asynchronous persistence tier.

## Deliverables

The [SRS](/Computer_Architecture/requirements/ticket_srs/), [architecture design](/Computer_Architecture/architecture/design/), [diagrams](/Computer_Architecture/diagrams/container/) and [decision records](/Computer_Architecture/adrs/03-inventory-authority/) define the proposed design. Implementation and load validation are pending.
