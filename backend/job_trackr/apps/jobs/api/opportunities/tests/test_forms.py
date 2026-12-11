# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/tests/test_forms.py

import json
import re
from html import unescape
from urllib.parse import urlencode

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.jobs.models import JobOpportunity
from apps.jobs.opportunities import services

pytestmark = pytest.mark.django_db
COLLECTION = reverse("job-opportunity-list")


@pytest.fixture
def browser(user):
    client = APIClient(enforce_csrf_checks=True)
    client.force_login(user)
    page = client.get(COLLECTION, HTTP_ACCEPT="text/html")
    assert page.status_code == 200
    assert b'name="csrfmiddlewaretoken"' in page.content
    return client


def test_create_from_browsable_form(browser):
    fields = {"title": "Engineer", "applied_on": ""}
    assert browser.post(COLLECTION, fields).status_code == 403
    assert not JobOpportunity.objects.exists()
    fields["csrfmiddlewaretoken"] = browser.cookies["csrftoken"].value
    response = browser.post(COLLECTION, fields, format="multipart")
    assert response.status_code == 201
    assert response.data["applied_on"] is None
    assert response.data["status"] == "SAVED"


def raw_request_body(page):
    assert page.status_code == 200
    content = re.search(
        r'<textarea\b[^>]*\bname="_content"[^>]*>(.*?)</textarea>',
        page.content.decode(),
        re.DOTALL,
    )
    assert content is not None
    return json.loads(unescape(content.group(1)))


@pytest.mark.parametrize("method", ["post", "patch"])
def test_generated_raw_request_can_be_submitted(browser, user, method):
    if method == "post":
        url = COLLECTION
        edit = {"title": "Engineer"}
    else:
        item = services.create_opportunity(user, {"title": "Engineer"})
        url = reverse("job-opportunity-detail", args=[item.pk])
        edit = {"notes": "Follow up"}

    page = browser.get(url, HTTP_ACCEPT="text/html")
    body = raw_request_body(page)
    if method == "patch":
        services.update_opportunity(user, item.pk, {"status": "APPLIED"})

    send = getattr(browser, method)
    headers = {"HTTP_X_CSRFTOKEN": browser.cookies["csrftoken"].value}
    response = send(url, {**body, **edit}, format="json", **headers)
    assert response.status_code == (201 if method == "post" else 200)
    data = response.json()
    assert data == browser.get(f"{COLLECTION}{data['id']}/").json()
    assert set(data) == {
        *services.EDITABLE_FIELDS,
        "id",
        "archived_at",
        "created_at",
        "updated_at",
    }
    assert data["applied_on"] is None and data["work_mode"] == ""
    assert data["status"] == ("SAVED" if method == "post" else "APPLIED")
    assert all(data[key] == value for key, value in edit.items())
    assert set(body) <= set(services.EDITABLE_FIELDS)
    if method == "patch":
        assert body == {}

    forbidden = send(url, {**body, **edit, "id": data["id"]}, format="json", **headers)
    assert forbidden.status_code == 400
    assert set(forbidden.json()) == {"id"}
    assert JobOpportunity.objects.count() == 1
    assert browser.get(f"{COLLECTION}{data['id']}/").json() == data


def test_urlencoded_patch_distinguishes_omitted_and_cleared_date(browser, user):
    item = services.create_opportunity(
        user, {"title": "Engineer", "status": "APPLIED", "applied_on": "2026-03-01"}
    )
    detail = reverse("job-opportunity-detail", args=[item.pk])
    token = browser.cookies["csrftoken"].value

    def patch(fields, **headers):
        return browser.patch(
            detail,
            urlencode({"csrfmiddlewaretoken": token, **fields}),
            content_type="application/x-www-form-urlencoded",
            **headers,
        )

    # Django checks the header for PATCH, even for a form-encoded body.
    assert patch({"notes": "Updated"}).status_code == 403
    headers = {"HTTP_X_CSRFTOKEN": token}
    edited = patch({"notes": "Updated"}, **headers)
    assert edited.status_code == 200
    assert edited.data["applied_on"] == "2026-03-01"
    cleared = patch({"applied_on": ""}, **headers)
    assert cleared.status_code == 200
    assert cleared.data["applied_on"] is None and cleared.data["notes"] == "Updated"
    assert item.events.count() == 1


@pytest.mark.parametrize("method", ["post", "patch"])
def test_transport_normalization_preserves_strict_field_validation(
    browser, user, method
):
    url = COLLECTION
    if method == "patch":
        item = services.create_opportunity(user, {"title": "Original"})
        url = reverse("job-opportunity-detail", args=[item.pk])
    token = browser.cookies["csrftoken"].value
    submit = getattr(browser, method)
    fields = {"title": "Changed", "csrfmiddlewaretoken": token, "applied_on": ""}
    headers = {"HTTP_X_CSRFTOKEN": token}
    json_response = submit(url, fields, format="json", **headers)
    assert json_response.status_code == 400
    assert set(json_response.data) == {"csrfmiddlewaretoken", "applied_on"}
    forbidden = {"owner": user.pk, "created_at": "today", "unknown": "value"}
    form_response = submit(url, {**fields, **forbidden}, format="multipart", **headers)
    assert form_response.status_code == 400
    assert set(form_response.data) == set(forbidden)
    assert not JobOpportunity.objects.filter(title="Changed").exists()


@pytest.mark.parametrize("action", ["archive", "restore"])
def test_visibility_action_advertises_no_writable_fields(browser, user, action):
    item = services.create_opportunity(user, {"title": "Engineer"})
    url = reverse(f"job-opportunity-{action}", args=[item.pk])
    metadata = browser.options(url).json()["actions"]["POST"]
    assert all(field["read_only"] for field in metadata.values())
    page = browser.options(url, HTTP_ACCEPT="text/html")
    assert b'name="title"' not in page.content


@pytest.mark.parametrize("action", ["archive", "restore"])
def test_visibility_action_accepts_csrf_only_form(browser, user, action):
    item = services.create_opportunity(user, {"title": "Engineer"})
    if action == "restore":
        services.set_archived(user, item.pk, archived=True)
    before = item.events.count()
    url = reverse(f"job-opportunity-{action}", args=[item.pk])
    fields = {"csrfmiddlewaretoken": browser.cookies["csrftoken"].value}
    assert browser.post(url, {}).status_code == 403
    assert browser.post(url, {**fields, "applied_on": ""}).status_code == 400
    assert (
        browser.post(
            url, fields, format="json", HTTP_X_CSRFTOKEN=fields["csrfmiddlewaretoken"]
        ).status_code
        == 400
    )
    assert item.events.count() == before
    for _ in range(2):
        response = browser.post(url, fields)
        assert response.status_code == 200
        assert (
            response.json()
            == browser.get(reverse("job-opportunity-detail", args=[item.pk])).json()
        )
        assert (response.data["archived_at"] is not None) == (action == "archive")
    assert item.events.count() == before + 1
    page = browser.options(url, HTTP_ACCEPT="text/html")
    raw = raw_request_body(page)
    response = browser.post(
        url, raw, format="json", HTTP_X_CSRFTOKEN=fields["csrfmiddlewaretoken"]
    )
    assert response.status_code == 200
    assert item.events.count() == before + 1
