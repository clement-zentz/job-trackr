# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/tests/test_opportunity_admin.py

import pytest
from django.contrib import admin
from django.contrib.auth.models import Permission
from django.test import RequestFactory
from django.urls import reverse

from apps.jobs.opportunities import services
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    ("permissions", "superuser", "can_view_event", "can_view_opportunity"),
    [
        ([], False, False, False),
        (["opportunityevent"], False, True, False),
        (["jobopportunity"], False, False, True),
        (["jobopportunity", "opportunityevent"], False, True, True),
        ([], True, True, True),
    ],
    ids=["neither", "event-only", "opportunity-only", "both", "superuser"],
)
def test_event_admin_parent_label_follows_opportunity_permission(
    client, permissions, superuser, can_view_event, can_view_opportunity
):
    item = services.create_opportunity(UserFactory(), {"title": "Private pursuit"})
    staff = UserFactory(is_staff=True, is_superuser=superuser)
    staff.user_permissions.add(
        *Permission.objects.filter(
            content_type__app_label="jobs",
            codename__in=[f"view_{model}" for model in permissions],
        )
    )
    client.force_login(staff)
    opportunity_url = reverse("admin:jobs_jobopportunity_change", args=[item.pk])
    assert client.get(opportunity_url).status_code == (
        200 if can_view_opportunity else 403
    )
    event_url = reverse(
        "admin:jobs_opportunityevent_change", args=[item.events.get().pk]
    )

    for url in [reverse("admin:jobs_opportunityevent_changelist"), event_url]:
        page = client.get(url)
        assert page.status_code == (200 if can_view_event else 403)
        assert (b"Private pursuit" in page.content) == (
            can_view_event and can_view_opportunity
        )
        if can_view_event and not can_view_opportunity:
            assert str(item.pk).encode() in page.content
            assert opportunity_url.encode() not in page.content
        if url == event_url and can_view_event and can_view_opportunity:
            assert opportunity_url.encode() in page.content


@pytest.mark.parametrize("model_name", ["jobopportunity", "opportunityevent"])
def test_admin_view_requires_explicit_permission_and_all_writes_disabled(
    client, model_name
):
    opportunity = services.create_opportunity(
        UserFactory(), {"title": "Private pursuit"}
    )
    obj = opportunity if model_name == "jobopportunity" else opportunity.events.get()
    staff = UserFactory(is_staff=True)
    client.force_login(staff)
    model_admin = admin.site.get_model_admin(type(obj))
    changelist = reverse(f"admin:jobs_{model_name}_changelist")
    detail = reverse(f"admin:jobs_{model_name}_change", args=[obj.pk])
    staff.user_permissions.add(
        Permission.objects.get(
            content_type__app_label="jobs", codename=f"change_{model_name}"
        )
    )
    assert client.get(changelist).status_code == client.get(detail).status_code == 403
    staff.user_permissions.add(
        Permission.objects.get(
            content_type__app_label="jobs", codename=f"view_{model_name}"
        )
    )
    assert client.get(changelist).status_code == client.get(detail).status_code == 200
    assert client.post(detail, {"title": "Changed"}).status_code == 403

    admin_user = UserFactory(is_staff=True, is_superuser=True)
    request = RequestFactory().get(detail)
    request.user = admin_user
    assert model_admin.has_view_permission(request, obj)
    assert not model_admin.get_actions(request)
    assert not model_admin.get_inline_instances(request, obj)
    client.force_login(admin_user)
    for endpoint in [
        detail,
        reverse(f"admin:jobs_{model_name}_add"),
        reverse(f"admin:jobs_{model_name}_delete", args=[obj.pk]),
    ]:
        assert client.post(endpoint, {"post": "yes"}).status_code == 403
    client.post(changelist, {"action": "delete_selected", "_selected_action": obj.pk})
    opportunity.refresh_from_db()
    assert opportunity.title == "Private pursuit" and opportunity.events.count() == 1
