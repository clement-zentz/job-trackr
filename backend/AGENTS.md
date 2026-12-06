# Backend engineering instructions

## Contracts

Preserve ownership checks, session authentication and CSRF behavior, paginated response shapes, and compatibility with existing data. Verify model changes with `make backend-validate`, which includes the migration drift check.

## Current conventions

Django and DRF code lives in `job_trackr/apps`. Use the existing pytest fixtures and factory-boy factories for API tests. Run a focused suite from the repository root with `make backend-test TEST_BACKEND=job_trackr/apps/jobs/tests/api/postings`. Test paths are relative to `backend/`.
