# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/users/tests/test_admin_account_deletion.py

import pytest
from django.contrib.auth.models import Permission
from django.db.models import PROTECT
from django.test import Client
from django.urls import reverse

from apps.jobs.models import JobOpportunity, OpportunityEvent
from apps.jobs.opportunities import services
from apps.jobs.tests.factories.job_candidacy import JobCandidacyFactory
from apps.jobs.tests.factories.job_posting import JobPostingFactory
from apps.tests.concurrency import run_contending_writes
from apps.users.models import User
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db


def deletion_request(client, owners, bulk, *, confirm):
    if bulk:
        fields = {
            "action": "delete_selected",
            "_selected_action": [u.pk for u in owners],
        }
        if confirm:
            fields["post"] = "yes"
        return client.post(reverse("admin:users_user_changelist"), fields)
    url = reverse("admin:users_user_delete", args=[owners[0].pk])
    return client.post(url, {"post": "yes"}) if confirm else client.get(url)


def grant(staff, app, codename):
    staff.user_permissions.add(
        Permission.objects.get(content_type__app_label=app, codename=codename)
    )


@pytest.mark.parametrize("bulk", [False, True], ids=["individual", "bulk"])
@pytest.mark.parametrize("superuser", [False, True], ids=["account-admin", "superuser"])
def test_account_deletion_cascades_through_opportunity_admin(client, bulk, superuser):
    staff = UserFactory(is_staff=True, is_superuser=superuser)
    if not superuser:
        grant(staff, "users", "view_user")
        grant(staff, "users", "delete_user")
    client.force_login(staff)
    owners = UserFactory.create_batch(2 if bulk else 1)
    retained = services.create_opportunity(UserFactory(), {"title": "Retained"})
    retained_event = retained.events.get()
    for owner in owners:
        services.create_opportunity(owner, {"title": "Private active role"})
        archived = services.create_opportunity(
            owner, {"title": "Private archived role"}
        )
        services.set_archived(owner, archived.pk, archived=True)

    preview = deletion_request(client, owners, bulk, confirm=False)
    assert preview.status_code == 200
    assert (b"Private active role" in preview.content) == superuser
    assert (b"Private archived role" in preview.content) == superuser
    assert not preview.context["perms_lacking"]
    assert deletion_request(client, owners, bulk, confirm=True).status_code == 302
    assert set(User.objects.values_list("pk", flat=True)) == {
        staff.pk,
        retained.owner_id,
    }
    assert list(JobOpportunity.objects.all()) == [retained]
    assert list(OpportunityEvent.objects.all()) == [retained_event]


@pytest.mark.parametrize("bulk", [False, True], ids=["individual", "bulk"])
def test_account_deletion_preserves_other_permission_checks(client, bulk):
    staff = UserFactory(is_staff=True)
    grant(staff, "users", "view_user")
    client.force_login(staff)
    owner = UserFactory()
    item = services.create_opportunity(owner, {"title": "Engineer"})
    post = JobPostingFactory(owner=owner)
    response = deletion_request(client, [owner], bulk, confirm=True)
    if bulk:
        # Without delete_user Django omits the action from the changelist.
        assert "delete_selected" not in response.content.decode()
    else:
        assert response.status_code == 403
    assert User.objects.filter(pk=owner.pk).exists()

    grant(staff, "users", "delete_user")
    preview = deletion_request(client, [owner], bulk, confirm=False)
    assert post._meta.verbose_name in preview.context["perms_lacking"]
    assert deletion_request(client, [owner], bulk, confirm=True).status_code == 403
    post.refresh_from_db()
    item.refresh_from_db()
    assert item.events.count() == 1


@pytest.mark.parametrize("bulk", [False, True], ids=["individual", "bulk"])
@pytest.mark.parametrize(
    "views",
    [
        [],
        ["jobopportunity"],
        ["opportunityevent"],
        ["jobopportunity", "opportunityevent"],
    ],
    ids=["neither", "opportunity-only", "event-only", "both"],
)
def test_mixed_preview_redacts_only_restricted_records(client, bulk, views):
    staff = UserFactory(is_staff=True)
    for permission in ["view_user", "delete_user"]:
        grant(staff, "users", permission)
    for model in ["jobposting", "jobcandidacy"]:
        for action in ["view", "delete"]:
            grant(staff, "jobs", f"{action}_{model}")
    for model in views:
        grant(staff, "jobs", f"view_{model}")
    client.force_login(staff)
    owners = UserFactory.create_batch(2 if bulk else 1)
    item = services.create_opportunity(
        owners[0], {"title": "Private opportunity title"}
    )
    event = item.events.get()
    posting = JobPostingFactory(owner=owners[0], title="Visible legacy posting")
    candidacy = JobCandidacyFactory(job_posting=posting)

    preview = deletion_request(client, owners, bulk, confirm=False)
    assert preview.status_code == 200
    assert b"Visible legacy posting" in preview.content
    for obj in [posting, candidacy, item, event]:
        name = obj._meta.model_name
        link = reverse(f"admin:jobs_{name}_change", args=[obj.pk]).encode()
        assert (link in preview.content) == (
            obj in [posting, candidacy] or name in views
        )
    assert (b"Private opportunity title" in preview.content) == (
        "jobopportunity" in views
    )
    assert dict(preview.context["model_count"])["opportunity events"] == 1
    assert not preview.context["perms_lacking"]
    assert deletion_request(client, owners, bulk, confirm=True).status_code == 302
    assert not User.objects.filter(pk__in=[owner.pk for owner in owners]).exists()


@pytest.mark.parametrize("bulk", [False, True], ids=["individual", "bulk"])
def test_preview_redacts_protected_opportunity_and_deletion_is_blocked(
    client, monkeypatch, bulk
):
    staff = UserFactory(is_staff=True)
    grant(staff, "users", "view_user")
    grant(staff, "users", "delete_user")
    client.force_login(staff)
    owner = UserFactory()
    item = services.create_opportunity(owner, {"title": "Protected private title"})
    monkeypatch.setattr(
        JobOpportunity._meta.get_field("owner").remote_field, "on_delete", PROTECT
    )

    for confirm in [False, True]:
        response = deletion_request(client, [owner], bulk, confirm=confirm)
        assert response.status_code == 200
        assert response.context["protected"]
        assert b"Protected private title" not in response.content
        assert (
            reverse("admin:jobs_jobopportunity_change", args=[item.pk]).encode()
            not in response.content
        )
    assert User.objects.filter(pk=owner.pk).exists()
    assert item.events.count() == 1


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("bulk", [False, True], ids=["individual", "bulk"])
def test_admin_account_deletion_waits_for_status_event(bulk):
    admin = UserFactory(is_staff=True, is_superuser=True)
    owners = UserFactory.create_batch(2 if bulk else 1)
    item = services.create_opportunity(owners[0], {"title": "Engineer"})
    retained = services.create_opportunity(UserFactory(), {"title": "Retained"})

    def confirm():
        client = Client()
        client.force_login(admin)
        return deletion_request(client, owners, bulk, confirm=True)

    response = run_contending_writes(
        lambda: services.update_opportunity(owners[0], item.pk, {"status": "OFFER"}),
        confirm,
    )
    assert response.status_code == 302
    assert not User.objects.filter(pk__in=[owner.pk for owner in owners]).exists()
    assert list(JobOpportunity.objects.all()) == [retained]
    assert list(OpportunityEvent.objects.values_list("opportunity_id", flat=True)) == [
        retained.pk
    ]
