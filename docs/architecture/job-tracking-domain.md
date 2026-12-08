# Unified job-tracking domain

**Status** — Accepted target architecture. This specification defines the opportunity model, its API and the four-PR replacement plan. [Decision record](../decisions/0001-unified-job-opportunity.md)

## Context and scope

JobTrackr is a personal job search dashboard in pre-production, with a freemium SaaS product planned and no production job data to preserve. Someone who has already interviewed through a referral should be able to enter the role once, select its current stage and leave the posting URL and application date blank.

Today the user owns a `JobPosting`, which requires a title, company and location. A posting can have one `JobCandidacy`. The candidacy inherits ownership through the posting, and its application date defaults to today. The jobs API exposes two collections. React has separate routes for each, and the candidacy creation page requires a posting ID. [Posting model](../../backend/job_trackr/apps/jobs/postings/models.py) · [Candidacy model](../../backend/job_trackr/apps/jobs/candidacies/models.py) · [Jobs router](../../backend/job_trackr/apps/jobs/urls.py) · [Candidacy creation page](../../frontend/src/features/jobs/candidacies/pages/JobCandidacyCreatePage.tsx)

The target remains a Django/DRF and PostgreSQL modular monolith with the domain in `apps.jobs` and a jobs feature in React/TypeScript. One **opportunity** represents one recruitment pursuit by one user. An **application** is the user's submission for that pursuit. A **status** describes its current recruitment stage. **Archiving** hides the record from the active list. An **event** records a specific lifecycle action. Users may track several pursuits at the same employer, including repeat applications for the same role.

Company and contact management, scheduling, structured notes, reminders, documents, analytics and subscription entitlements are outside this release. A later feature with a concrete need can reference the opportunity ID and enforce the same ownership boundary. Employer and source names can remain plain text today. This design adds no billing hooks, shared catalog, repository layer, message broker or separate service.

## Current state in `JobOpportunity`

One user owns many opportunities. Each opportunity owns its events and carries everything needed to display or filter its current state. Only the title is required from the user on creation. A descriptive label such as “Open application to Acme” suffices when there is no formal job title.

| Field | Type and default | Meaning and validation |
| --- | --- | --- |
| `id`, `owner` | Server-generated UUIDv7 primary key, required foreign key to the configured user model | Stable resource identity and immutable owner. Reuse the project's UUID generator. |
| `title`, `employer_name` | Strings up to 255 characters each | Trim both. Require a nonblank title. Employer is optional, including when a recruiter has withheld the name. |
| `description`, `notes` | Optional plain text | The role as described by the employer and the user's private observations, respectively. Preserve line breaks. Limit of 20,000 characters per field. |
| `posting_url` | Optional URL, up to 2,000 characters | Absolute HTTP or HTTPS URL with a host. Store as a reference. The backend never fetches it on save. |
| `source` | Optional string, up to 255 characters | Where the lead came from, such as a named platform, referral, direct contact or spontaneous outreach. Open text accommodates new sources at the cost of uniform analytics. |
| `location`, `work_mode` | Optional location text up to 255 characters and optional choice | Location describes the place or geographic restriction. Work mode is one of `ONSITE`, `HYBRID` or `REMOTE` when known. |
| `employment_terms`, `salary_text` | Optional strings up to 255 characters each | Preserve terms such as “part-time, six-month contract” and “€50–60k gross per year”. No inferred currency, period or numeric comparisons. |
| `status` | Required choice, defaults to `SAVED` | Current recruitment stage. Accept any listed stage on creation. |
| `applied_on` | Nullable calendar date, defaults to null | Actual submission date when supplied by the user. Date-only input retains its calendar day across time zones. |
| `archived_at` | Nullable timezone-aware timestamp, defaults to null | Null means active. Archive and restore operations control this field. |
| `created_at`, `updated_at` | Required server timestamps | Set both on creation in UTC. Advance `updated_at` for a persisted change, including archive and restore. |

Use an empty string for omitted optional text, including an unspecified work mode. Trim surrounding whitespace on single-line text. Use null for absent dates and timestamps. On partial updates, omission preserves the existing field. Enforce field limits, types and allowed values before persistence. Database constraints must enforce required columns, valid enum values (including the empty work-mode sentinel), a nonblank trimmed title, the status/date rule below, and foreign keys. A title, employer or URL can recur even for one owner. Posting-specific flags such as easy apply and active hiring have no role in the opportunity workflow. The posting publication date is deferred.

## Recruitment stages and dates

| Status | Use it when |
| --- | --- |
| `SAVED` | The user is tracking a lead before applying or entering a recruitment process. |
| `APPLIED` | The user has submitted an application, possibly on an unknown date. |
| `INTERVIEWING` | The user is in screening, interviews or technical assessments. This covers an employer-initiated process with no formal submission. |
| `OFFER` | The employer has made an offer and the user is considering it. |
| `ACCEPTED` | The user accepted an offer. A start date is unnecessary. |
| `REJECTED` | The employer ended the pursuit without hiring the user. |
| `WITHDRAWN` | The user ended the pursuit, including declining an offer. Simply putting a lead out of sight is an archive action. |

More granular activities can be added when a product requirement justifies them. Every stage can change directly to any other stage, including reopening after an outcome. A status change leaves the archive state alone. An owner can view and edit an archived opportunity and restore it with its current status intact.

`applied_on` may be unknown at every post-submission stage. A null date on `APPLIED` means the submission is known and its date is unknown. A null date on `INTERVIEWING` leaves open whether a formal submission ever happened. Never fill the date from creation, today's date, a status transition or a history timestamp. Entering or correcting a date by itself leaves status unchanged. Pipeline counts cannot serve as exact submission counts. Reconsider a separate submission state only if accurate submission analytics become a product requirement.

`SAVED` requires a null `applied_on`. To correct a dated application back to a pre-application lead, explicitly clear its date in the same update. The frontend explains that the date will be cleared and asks for confirmation before sending both fields. Reject an inconsistent request as a whole. To set a submission date on a saved lead, send the new stage and the date together. This keeps the saved view meaningful and prevents a status edit from silently erasing a date.

## Lifecycle history in `OpportunityEvent`

The opportunity row answers “where does this stand?” Its timeline answers “what did I record, and in what order?” It can later support counts of recorded transitions. A user who first records an accepted offer has supplied no evidence about time spent interviewing.

| Field | Type and meaning |
| --- | --- |
| `id`, `opportunity` | Increasing integer primary key (prefer Django’s `BigAutoField`) and required foreign key to the opportunity. The parent determines ownership. |
| `event_type` | Required choice from the four types below. |
| `previous_status`, `new_status` | Nullable recruitment choices with the shapes below. The service derives both from the operation. |
| `recorded_at` | Required server-generated, timezone-aware timestamp marking when JobTrackr recorded the action. |

| Event | When to append | Previous → new status |
| --- | --- | --- |
| `CREATED` | Exactly once, including retrospective entry at a later stage | null → initial status |
| `STATUS_CHANGED` | The stored recruitment status actually changes | old → new, both present and different |
| `ARCHIVED` | The opportunity becomes archived | both null |
| `UNARCHIVED` | The opportunity becomes active again | both null |

Enforce event types, status membership and the allowed null/equality combinations with database checks. Use explicit IS NULL and IS NOT NULL predicates for each event shape. SQL CHECK accepts UNKNOWN, so comparing two statuses alone cannot require their presence. A conditional unique constraint on the parent for `CREATED` prevents a second creation event. Atomic creation supplies the required first event. The status pair provides the initial event context. Keep free-form context in opportunity notes for the MVP. Events have no individual descriptions, editing or independent deletion.

List events newest first by event ID within the opportunity. Serializing writes on that parent makes this the recording order even when clocks tie. Show `recorded_at` with each row. Backend-generated events are retrieved only through their parent. An integer key supplies deterministic recording order without a UUIDv7 or a separate sequence per parent. Omit the globally sequential key from public responses. `CREATED` marks entry into the tracker and can be months after `applied_on`. The initial timeline supports entering any current stage retrospectively. It does not reconstruct skipped stages or accept backdated events.

A correction to the current status appends a transition from the actual stored value. Prior entries remain as recorded. Correcting an accidental `ACCEPTED` entry leaves evidence of a tracker edit, which cannot establish that the user accepted an offer. Analytics must account for corrections and skipped stages when interpreting transitions. Correcting a submission date or editing notes changes only the opportunity. There is no generic field audit trail, public event editor or reconstruction of current state by replay. Permanent deletion of the opportunity removes all its events in the same transaction. Account deletion cascades to owned opportunities and their histories. Archiving retains both.

## Authorization and writes

Authenticate through the existing session and require CSRF protection for unsafe browser requests. Assign the owner from the authenticated user. Reject attempts to set the owner, IDs, event payloads, timestamps or archival state via ordinary create/update fields. Render user text as plain text. Only render validated HTTP(S) URLs as external links and isolate the opener when opening a new tab. Limit sorts and filters to supported fields.

Begin every list, count, detail, update, archive, restore and delete query with the authenticated owner's opportunities. Apply archive and status filters to lists only. For history, resolve the parent in the same owner scope, including archived parents, before querying events. Return the same 404 for a foreign ID and an absent ID, including on nested routes.

Put writes in a small set of explicit domain service operations inside `apps.jobs`. Use a PostgreSQL transaction for each operation. Create the opportunity and its first event together. For edits, archive, restore and deletion, lock and re-read the owner-scoped opportunity before comparing or changing it. Validate the merged state, apply only the requested fields, and append any required event in that transaction. If an event insert fails, roll back the opportunity write. A no-op changes neither timestamps nor history.

Two concurrent archive requests produce one event. Concurrent requests for different statuses each compare against the state under lock. If both change it, their events form a chain and the later serialized write determines the final status. A notes-only patch preserves a concurrent status edit. A retry of the same desired state is a no-op while that state still holds. After an intervening change the same request may be a fresh transition. Collection creation is a separate operation each time, so the client should verify an ambiguous create result before retrying. These rules give consistent history while allowing a stale client to overwrite a newer edit to the same field. The frontend submits only intentionally modified fields. Last write wins for same-field conflicts. Optimistic locking, revision numbers, conditional writes and conflict resolution are deferred until needed.

Django admin is read-only for both models. Only explicitly authorized administrators may inspect records across owners. Disable add, change, delete, bulk mutation actions and editable event inlines. Demo data creation, imports and any future administrative writer must use the same domain operations with a server-established owner.

## API and user workflow

The collection path is `/api/v1/jobs/opportunities/`. Paths below are relative to that collection. Follow the shared page-number pagination envelope (`count`, `next`, `previous`, `results`) for both lists. [Existing pagination](../../backend/job_trackr/apps/common/api/pagination.py)

| Request | Responsibility |
| --- | --- |
| GET collection | List active opportunities by default. Within the owner scope, combine archive and status filters with a case-insensitive substring search across title, employer name or location. Paginate the filtered results. Sort by most recently updated, then by ID for ties. |
| POST collection | Create with a title and optional fields, including an explicit initial stage. Return 201 with the current representation. |
| GET or PATCH `{id}/` | Read details or edit supplied fields, including status and application date together. Return the current representation on success. |
| POST `{id}/archive/` or `{id}/restore/` | Set the desired visibility. Return 200 with the current representation, including on repeat. |
| GET `{id}/events/` | Return the parent's read-only timeline. The service generates every event. |
| DELETE `{id}/` | Permanently delete the owned opportunity and its history. Return 204 on success. |

Choose indexes in PR 2 for demonstrated access patterns: owner-scoped lists filtered by archive state and recruitment status, sorted by modification time and ID, and parent-scoped events in recording order. Simple substring matching suffices for MVP search.

Present one creation flow for saving a lead or entering an application at its actual stage. Keep the date optional and visibly unknown when absent. From the same detail view a user can edit the role, update recruitment progress, inspect its timeline, archive or restore it, or confirm permanent deletion. Saved leads and in-progress applications are filters over the same list and link to the same identity. A referral at interview stage can therefore appear in the pipeline even without a known submission date.

Integrate with the authenticated router, shared form controls, Axios client and session-bound query/mutation handling. After a successful edit, refresh the affected detail, filtered lists and timeline. After deletion, discard the cached detail and history and return to the refreshed list. On validation failure retain the user's input and show the field error. Logging out or switching accounts must remove private cached data and prevent old in-flight responses from populating the next session. [Router](../../frontend/src/router.tsx) · [API client](../../frontend/src/api/client.ts) · [Session cache](../../frontend/src/features/auth/cache.ts)

## Delivery and acceptance

| PR | Deliverable and exit condition |
| --- | --- |
| 1. Architecture | Independently review this specification and the accepted ADR. |
| 2. Backend | Add models, additive Django schema migrations and opportunity endpoints in `apps.jobs`. Exercise the new contract against local PostgreSQL. The existing posting and candidacy API and UI continue to work. |
| 3. Frontend | Connect the unified workflow to the new API, including navigation and the authenticated landing route. Verify creation, editing, history and archive/restore end to end. Keep legacy routes functional during coexistence. |
| 4. Cleanup | Remove legacy routes, models, tables, admin registrations and consumers. Update or retire affected demo tooling, fixtures, tests and instructions. Verify that only the unified workflow remains and the final schema installs cleanly. |

The two domains use separate records during development. Preserve unrelated features, including authentication and account management. Existing job data is disposable. Any destructive database operation requires separate, explicit owner authorization. Each PR can run and be tested on its own without data copying, compatibility adapters, dual writes, synchronization or rollout flags. In PR 4 check cross-app migration dependencies, the swappable user dependency and already-applied migration histories before considering consolidation. Keep ordinary incremental removal migrations if consolidation would break a supported migration path. Run migration drift and clean database installation checks. [Current jobs migration](../../backend/job_trackr/apps/jobs/migrations/0001_initial.py)

Use synthetic accounts and the existing Django/DRF and React test infrastructure for these acceptance cases.

- Create from a title alone and directly at `INTERVIEWING` without an employer, URL or application date. Each has one creation event with its initial stage. Create two distinct opportunities with the same title and employer.
- Skip a stage, reopen a rejected opportunity, and correct a mistaken status. Check each old/new pair. Change or clear a submission date independently. Reject a dated `SAVED` record without a partial write.
- Archive twice, edit the archived opportunity, then restore twice. Check list membership, unchanged status across archive/restore and one event per visibility change. Notes edits and no-op writes add no events.
- With two accounts, exercise every endpoint for active and archived records. Check scoped counts, nested 404s, unauthenticated access, CSRF failures, forged ownership and invalid inputs. Check direct database constraint failures and both deletion cascades.
- Use separate PostgreSQL transactions to exercise competing writes to one parent. Assert the event chain, deterministic ordering, final state and preservation of unrelated edits. Induce an event insertion failure to verify rollback. Verify both admin models prohibit writes, privileged reads require permission, and supported non-HTTP writers preserve the same invariants.
- In the UI, enter a retrospective application, find it through filters, correct it and inspect its history. Exercise validation errors, archived detail, restore, deletion and account switching with a pending request.
- Search each supported field with mixed case. Combine search with status, archive and pagination, including a matching record owned by another user. Verify counts and results stay owner-scoped.
- Confirm a dated return to `SAVED` sends only the changed status and explicit null date. Cancelling sends no request. Verify a stale notes edit leaves a concurrent status edit intact.
- Test invalid nullable event shapes, equal status pairs on a change and duplicate creation events directly against PostgreSQL. Verify the timeline exposes recording times in deterministic order and omits internal event IDs.
- Verify posting URLs accept only HTTP(S), saving makes no outbound request, and the UI renders user text and external links safely.
