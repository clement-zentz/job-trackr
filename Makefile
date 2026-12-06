# Makefile
.PHONY: up build build-nc restart logs down down-v reset-compose prune-global bash psql \
manage migrations migrate superuser django-check \
validate backend-validate frontend-validate django-test-check \
backend-mypy test-db backend-test backend-coverage down-test frontend-test pre-commit \
backend-deptry backend-upgrade backend-upgrade-package backend-sync frontend-update frontend-outdated

COMPOSE_DEV=docker compose -f compose.dev.yml
COMPOSE_TEST=docker compose --project-name job-trackr-test -f compose.test.yml

# --- docker ---
up:
	$(COMPOSE_DEV) up

build:
	$(COMPOSE_DEV) build

build-nc:
	$(COMPOSE_DEV) build --no-cache

restart:
	$(COMPOSE_DEV) restart

logs:
	$(COMPOSE_DEV) logs

down:
	$(COMPOSE_DEV) down --remove-orphans

down-v:
	$(COMPOSE_DEV) down -v --remove-orphans

reset-compose:
	$(COMPOSE_DEV) down -v --remove-orphans --rmi all

prune-global:
	./scripts/prune_global_docker.sh

SERVICE ?= backend
bash:
	$(COMPOSE_DEV) exec $(SERVICE) bash

USER_DB ?= dev_user
DATABASE ?= dev_database
psql:
	$(COMPOSE_DEV) exec database psql -U $(USER_DB) -d $(DATABASE)

# --- backend (Django) ---
BACKEND_PYTHON := /app/.venv/bin/python
MANAGE := job_trackr/manage.py

# make manage CMD="<command> <args>"
manage:
	$(COMPOSE_DEV) exec backend $(BACKEND_PYTHON) $(MANAGE) $(CMD)

migrations:
	$(COMPOSE_DEV) run --rm \
		--entrypoint "" \
		backend $(BACKEND_PYTHON) $(MANAGE) makemigrations $(APP)

migrate:
	$(COMPOSE_DEV) exec backend $(BACKEND_PYTHON) $(MANAGE) migrate $(APP)

superuser:
	$(COMPOSE_DEV) exec backend $(BACKEND_PYTHON) $(MANAGE) createsuperuser

django-check:
	$(COMPOSE_DEV) exec backend $(BACKEND_PYTHON) \
		-c "import django; print(django.get_version())"

# --- Tooling ---
BACKEND_RUN := uv --directory backend run --locked --no-env-file
DJANGO_TEST_SETTINGS := job_trackr.settings.test
# Clear libpq overrides that can bypass Django's fixed test database host.
BACKEND_TEST_RUN := env -u PGHOSTADDR -u PGSERVICE $(BACKEND_RUN)
BACKEND_PYTEST := $(BACKEND_TEST_RUN) pytest --ds=$(DJANGO_TEST_SETTINGS)

validate: backend-validate frontend-validate

backend-validate: django-test-check backend-mypy test-db
	$(BACKEND_RUN) ruff check --no-fix .
	$(BACKEND_RUN) ruff format --check .
	$(BACKEND_TEST_RUN) python $(MANAGE) makemigrations --check --dry-run --settings=$(DJANGO_TEST_SETTINGS)
	$(BACKEND_PYTEST)

frontend-validate:
	npm --prefix frontend run lint
	npm --prefix frontend run typecheck
	npm --prefix frontend run test:run
	npm --prefix frontend run build

django-test-check:
	$(BACKEND_TEST_RUN) python $(MANAGE) check --settings=$(DJANGO_TEST_SETTINGS)

backend-mypy:
	$(BACKEND_RUN) mypy job_trackr scripts

test-db:
	$(COMPOSE_TEST) up -d --wait database

backend-test: test-db
	$(BACKEND_PYTEST) $(TEST_BACKEND)

backend-coverage: test-db
	$(BACKEND_PYTEST) $(TEST_BACKEND) --cov \
		--cov-report=term-missing \
		--cov-report=html

down-test:
	$(COMPOSE_TEST) down -v --remove-orphans

frontend-test:
	npm --prefix frontend run test:run -- $(TEST_FRONTEND)

pre-commit:
	uv tool run pre-commit@4.6.2 run --all-files

# --- Dependencies ---
backend-deptry:
	$(BACKEND_RUN) deptry .

backend-upgrade:
	cd backend && uv lock --upgrade

backend-upgrade-package:
	cd backend && uv lock --upgrade-package $(PKG)

backend-sync:
	uv --directory backend sync --locked --all-groups

frontend-update:
	cd frontend && npm update

frontend-outdated:
	cd frontend && npm outdated
