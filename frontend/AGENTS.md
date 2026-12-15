# Frontend engineering instructions

## Contracts

Preserve `/jobs/opportunities` as the authenticated landing route, session handling, and request and response shapes. Check the corresponding backend contract when refactoring API calls.

## Current conventions

React feature code lives in `src/features`, with Axios configured in `src/api/client.ts`. Reuse the Vitest and Testing Library helpers in `src/tests/utils.tsx` for tests that need a query client. Run a focused suite from the repository root with `make frontend-test TEST_FRONTEND=src/features/jobs/opportunities`. Omit the `frontend/` prefix in file filters.
