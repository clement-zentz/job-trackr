# ADR 0001 — Track a user's recruitment pursuit as one opportunity

**Status** — Accepted and implemented. The [domain specification](../architecture/job-tracking-domain.md) defines the current architecture.

## Context

Before this decision, JobTrackr gave the user a posting and, optionally, one candidacy attached to it. The user had to supply a posting before recording an application. This worked for an advertised vacancy but asked someone approached directly for an interview to describe a posting that may never have existed. Postings belonged to individual users. The product had no shared inventory of vacancies or production job data that needed to survive the replacement.

## Decision

Give each recruitment pursuit one user-owned `JobOpportunity` with a stable identity from discovery through outcome. Store current facts, including recruitment status and archival state, on that record. Append an `OpportunityEvent` when the record is created, changes stage, is archived or is restored. Commit the change and its event together. Keep the domain in the existing Django jobs app and expose it as one resource to the React jobs feature.

## Alternatives and rationale

| Option | Benefit | Cost for this product |
| --- | --- | --- |
| Separate posting and candidacy | Distinguishes an advertised vacancy from each application against it. Useful when many applicants use a shared catalog. | Private, one-to-one records provide little reuse. Even a single combined form would leave two identities and an extra ownership relationship in the API and database. |
| Unified opportunity alone | One creation step, one ownership boundary and the smallest write surface. | Editing the current stage erases evidence of earlier stages. A last-modified timestamp cannot tell a user whether they had an interview or just edited their notes. |
| Unified opportunity with lifecycle history | One creation step and identity, plus enough history to explain a change of stage or visibility. Current lists read directly from the opportunity. | Each lifecycle write must also maintain the event sequence. Every mutation path must preserve that transaction. |

The third option serves both the person saving a lead and the person recording an outcome months later. Both can start with the facts they have. A small, generated history answers what happened in the tracker without requiring an audit of every text edit or a replay to determine the current stage.

## Consequences

- The user can save, apply, reopen, archive and restore the same record. Related history inherits one ownership boundary. The API and frontend can share one identity across filtered views.
- Employer and posting details may repeat across pursuits. The initial design accepts that duplication for independently owned records.
- History covers actions users record. Corrections and skipped stages limit what the timeline establishes about real-world milestones. A referral can reach interview without a formal submission, so pipeline counts cannot measure exact submission totals. Permanent deletion also removes the associated history.
- During the staged replacement the old and new records were independent. The final phase retired the previous API and replaced the first-party migration histories while the project was in pre-production. Databases initialized with the previous schema require reinitialization, including recreation of accounts and opportunity data.

## Reconsideration

Revisit a separate posting entity if a shared vacancy catalog, job aggregation or multiple independent applications tied to a single canonical posting becomes a product requirement. A shared posting would need its own identity, visibility and update rules while each user's pursuit would still need private state. Revisit the history policy if users need to date or correct historical stages individually, or if reporting requires verified event times. Those needs can be evaluated independently of the opportunity's ownership model.
