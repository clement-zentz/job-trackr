# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/tests/test_concurrency.py

import pytest
from django.core.exceptions import ValidationError

from apps.jobs.opportunities import services
from apps.tests.concurrency import run_contending_writes
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db(transaction=True)


def test_competing_archives_append_one_event():
    owner = UserFactory()
    item = services.create_opportunity(owner, {"title": "Developer"})

    def archive():
        return services.set_archived(owner, item.id, archived=True)

    result = run_contending_writes(archive, archive)
    item.refresh_from_db()
    assert item.archived_at == result.archived_at
    assert list(item.events.values_list("event_type", flat=True)) == [
        "ARCHIVED",
        "CREATED",
    ]


@pytest.mark.parametrize("patch", [{"status": "OFFER"}, {"notes": "Follow up"}])
def test_waiting_patch_uses_committed_state(patch):
    owner = UserFactory()
    item = services.create_opportunity(owner, {"title": "Developer"})
    run_contending_writes(
        lambda: services.update_opportunity(owner, item.id, {"status": "INTERVIEWING"}),
        lambda: services.update_opportunity(owner, item.id, patch),
    )
    item.refresh_from_db()
    chain = [(None, "SAVED"), ("SAVED", "INTERVIEWING")]
    if "status" in patch:
        chain.append(("INTERVIEWING", "OFFER"))
    assert (
        list(item.events.order_by("id").values_list("previous_status", "new_status"))
        == chain
    )
    assert item.status == chain[-1][1]
    assert item.notes == patch.get("notes", "")


def test_waiting_status_patch_validates_concurrently_added_date():
    owner = UserFactory()
    item = services.create_opportunity(
        owner, {"title": "Developer", "status": "APPLIED"}
    )
    with pytest.raises(ValidationError, match="applied_on"):
        run_contending_writes(
            lambda: services.update_opportunity(
                owner, item.id, {"applied_on": "2026-03-01"}
            ),
            lambda: services.update_opportunity(owner, item.id, {"status": "SAVED"}),
        )
    item.refresh_from_db()
    assert item.status == "APPLIED"
    assert item.applied_on.isoformat() == "2026-03-01"
    assert item.events.count() == 1
