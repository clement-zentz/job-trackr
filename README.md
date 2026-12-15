<!-- README.md -->

# 📊 JobTrackr

JobTrackr is a personal dashboard for tracking a job search. Each recruitment pursuit is one opportunity, from a saved lead to an offer or other outcome. You can record the current stage, review its history, and archive or restore it. The signed-in dashboard is [`/jobs/opportunities`](http://localhost:5173/jobs/opportunities). [Domain specification](docs/architecture/job-tracking-domain.md)

## Local development

Run `make up` from the repository root with Docker Compose and open [JobTrackr](http://localhost:5173). The backend applies Django migrations at startup. Use `make superuser` to create a local Django admin account if needed.

### Reset a database initialized with the previous schema

The `users` and `jobs` migration histories were intentionally replaced before the first production release. Installations using the previous schema require a fresh database. **This reset deletes all database contents, including accounts, authentication records, opportunities and lifecycle history.** Run these commands manually from the repository root for the standard local Compose project and its database volume.

```sh
docker compose --project-name job-trackr-dev -f compose.dev.yml down
docker volume rm job-trackr-dev_database_data
docker compose --project-name job-trackr-dev -f compose.dev.yml up -d --wait database
docker compose --project-name job-trackr-dev -f compose.dev.yml run --rm --build --no-deps backend \
  /app/.venv/bin/python job_trackr/manage.py migrate --noinput
docker compose --project-name job-trackr-dev -f compose.dev.yml up -d --wait --build
make manage CMD="migrate --check"
```

The reset targets the PostgreSQL volume. Register a new account or seed demo accounts after initialization.

### Demo accounts

```sh
make manage CMD="seed_demo_jobs --users 3 --opportunities 60"
```

`--opportunities` is the total across all demo users, with at least one per user. Defaults are three users and 330 opportunities. Sign in as `demo_user_0`, `demo_user_1`, or `demo_user_2` with `demo-password`. Their email addresses are already verified. Sample histories include stage changes, archiving, and restoration.

The command requires Django's `DEBUG=True`. Add `--reset` to replace the accounts marked by the command in the reserved `JobTrackr demo accounts` group and delete their associated data. A username or email collision with an unrelated account stops the seed.

## Deploying the new baseline

Point the production backend image at an empty PostgreSQL database and run `python job_trackr/manage.py migrate --noinput` using the production environment before starting the application. The production container starts Gunicorn, so run migrations as a separate deployment step. Installations with the previous schema must be reinitialized on a fresh database and users must recreate their accounts. CI verifies the baseline against disposable PostgreSQL using the production backend image.

## 🤝 Contribute

Contributions are welcome, under certain conditions:

- Please contact me before your first pull request so that we can discuss your motivations
- Handwritten code, pull requests, and comments are preferred, although AI is not strictly prohibited
- Permissions will be granted depending on contributions and trust level

---

Thank you for taking the time to read this far! 🙂
