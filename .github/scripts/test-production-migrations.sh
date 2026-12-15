#!/usr/bin/env bash
# .github/scripts/test-production-migrations.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

PROJECT="job-trackr-migrations-$$"

COMPOSE=(
  docker compose
  --project-name "${PROJECT}"
  --profile migrations
  -f "${REPO_ROOT}/compose.test-prod.yml"
)

cleanup() {
  local status=$?

  if ((status != 0)); then
    "${COMPOSE[@]}" logs --no-color database || true
  fi

  "${COMPOSE[@]}" down --volumes --remove-orphans || true
}

trap cleanup EXIT

# Build the production backend image unless already built.
if [[ "${SMOKE_SKIP_BUILD:-0}" != "1" ]]; then
  "${COMPOSE[@]}" build backend
fi

# Start PostgreSQL and wait for its health check.
"${COMPOSE[@]}" up -d --no-build --wait database

# Execute all migration checks in one temporary backend container.
"${COMPOSE[@]}" run --rm -T --no-deps backend sh -eu <<'SMOKE'
  echo "1/4: Apply migrations"
  python job_trackr/manage.py migrate --noinput

  echo "2/4: Verify no migrations remain pending"
  python job_trackr/manage.py migrate --check

  echo "3/4: Verify repeated execution"
  python job_trackr/manage.py migrate --noinput

  echo "4/4: Verify the jobs schema"
  python job_trackr/manage.py shell --no-imports <<'PY'
from django.db import connection

tables = set(connection.introspection.table_names())
missing = {"job_opportunity", "opportunity_event"} - tables
obsolete = {"job_posting", "job_candidacy"} & tables
if missing or obsolete:
    raise SystemExit(f"Jobs schema mismatch. Missing {sorted(missing)}, obsolete {sorted(obsolete)}")
PY
SMOKE

echo "Production migration smoke test passed."
