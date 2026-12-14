# Local opportunity browser checks

Run from the repository root with the locked dependencies installed. Use a fresh
Compose test database and a private browser window. The commands below use the
test settings, two synthetic accounts and loopback addresses only.

In the first terminal, start Django against the disposable database.

```bash
make test-db
env -u PGHOSTADDR -u PGSERVICE uv --directory backend run --locked --no-env-file \
  python job_trackr/manage.py shell --settings=job_trackr.settings.test <<'PY'
from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command

settings.ALLOWED_HOSTS = ["127.0.0.1"]
settings.CSRF_TRUSTED_ORIGINS = ["http://127.0.0.1:5179"]
call_command("migrate", interactive=False)
for name in ["review_alpha", "review_beta"]:
    email = f"{name}@example.invalid"
    user = get_user_model().objects.create_user(name, email, "synthetic-review-password")
    EmailAddress.objects.create(user=user, email=email, verified=True, primary=True)
call_command("runserver", "127.0.0.1:8179", use_reloader=False)
PY
```

In the second terminal, start Vite with a local API proxy.

```bash
VITE_API_URL=/api VITE_API_PROXY_TARGET=http://127.0.0.1:8179 \
  npm --prefix frontend run dev -- --host 127.0.0.1 --port 5179 --strictPort
```

Open [JobTrackr](http://127.0.0.1:5179) and sign in as `review_alpha` with
`synthetic-review-password`. Inspect the requests in the browser's Network tab.

1. Save a title alone. Create another opportunity at Interviewing with a date
   and location. Enter a 256-character salary and collapse the optional section.
   Submit and check that the field is visible and focused. Correct it to 255
   unbroken characters. At 320 px wide the detail should fit without horizontal
   scrolling. Check that the creation event shows the initial stage.
2. Select Saved. Cancel the confirmation and check that no PATCH was sent.
   Confirm it and expect only `{"status":"SAVED","applied_on":null}`.
3. Archive the role. Find it using Archived, Saved and a mixed-case location
   search. Open the row with the keyboard. Edit only notes and check the PATCH
   body. Restore and check the history for one event per visibility change,
   with no event for notes. Cancel deletion, then confirm and check the list URL.
4. Enter a new draft from a filtered list. Go offline in DevTools and submit.
   The session check should fail and leave the draft intact. No POST should
   be sent, even after going back online. Submit again when online.
5. Throttle the connection, submit a new opportunity and sign out while the
   response is pending. Sign in as `review_beta`. Check that the previous
   search, draft and records are absent. An aborted request can still commit
   for the first account.
6. Use Back and Forward to revisit earlier searches. Check that the app does
   not display or send the previous account's filters. The browser may still
   retain earlier URLs in its own history.
7. Sign back in as `review_alpha`. Leave a creation draft and a role edit
   open in separate tabs. Sign out and sign in as `review_beta` in another
   tab. Both drafts should disappear. Check that no draft is submitted under
   the second account.

Stop Vite and Django with Ctrl+C, then run `make down-test`. For deterministic
timing and error cases, run
`make frontend-test TEST_FRONTEND=src/features/jobs/opportunities`.
