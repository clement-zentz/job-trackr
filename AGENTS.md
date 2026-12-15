# JobTrackr engineering instructions

- Preserve application behavior and public contracts unless the owner explicitly requests a change. Use existing regression tests and cover specific behavior at risk during refactoring.
- Use local test services and synthetic data. Production environments, credentials, and user data are outside the development workflow.
- The owner manages Git and GitHub operations. Limit Git use to read-only inspection. The owner runs pre-commit, which can rewrite and stage files.
- Consult the [domain specification](docs/architecture/job-tracking-domain.md) for the unified opportunity domain and its acceptance cases.
- The fresh `users` and `jobs` migrations define the production baseline. Use normal incremental migrations after this baseline. Follow the [local reset instructions](README.md#reset-a-database-initialized-with-the-previous-schema) for databases initialized with the previous history.

## Testing conventions

- Colocate backend tests with the implementation they exercise in a
  `tests/` directory within the relevant package. Avoid maintaining a
  separate test hierarchy that mirrors the implementation.
- Place cross-package integration tests, shared fixtures and test
  utilities at the nearest appropriate common ancestor.
- Apply this convention to new and relocated tests. Do not reorganize
  unrelated existing tests unless explicitly requested.

## Validation

Use GNU Make, uv with Python 3.12, Node.js 24 with npm, and a local Docker Engine with Docker Compose that supports `up --wait`. Keep TCP port 5433 available for the test PostgreSQL service.

From the repository root, install locked dependencies with `make backend-sync` and `npm --prefix frontend ci`. Run `make validate` for the whole application or `make backend-validate` and `make frontend-validate` for one side. Run both sides for changes to a shared API contract.

Backend tests and migration checks use the disposable Compose test database. Run `make down-test` to remove it and release port 5433 after validation.

Validation must not modify tracked source files or Git state.
