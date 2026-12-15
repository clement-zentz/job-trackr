# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/tests/test_access.py

from uuid import uuid4

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.jobs.models import JobOpportunity, OpportunityEvent
from apps.jobs.opportunities import services
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db
COLLECTION = reverse("job-opportunity-list")


@pytest.mark.parametrize("resource", ["postings", "candidacies"])
def test_removed_job_endpoints_return_404(authenticated_client, resource):
    collection = f"/api/v1/jobs/{resource}/"
    assert authenticated_client.get(collection).status_code == 404
    assert authenticated_client.post(collection, {}, format="json").status_code == 404
    assert authenticated_client.get(f"{collection}1/").status_code == 404


DETAIL_REQUESTS = [
    ("get", "", None),
    ("patch", "", {"notes": "edit"}),
    ("delete", "", None),
    ("post", "archive/", {}),
    ("post", "restore/", {}),
    ("get", "events/", None),
]


@pytest.mark.parametrize("archived", [False, True])
def test_foreign_records_are_indistinguishable_from_missing(
    authenticated_client, user, archived
):
    other = UserFactory()
    own = services.create_opportunity(user, {"title": "Own"})
    foreign = services.create_opportunity(other, {"title": "Foreign"})
    for item in [own, foreign]:
        services.set_archived(item.owner, item.id, archived=archived)
    listing = authenticated_client.get(
        COLLECTION, {"archived": str(archived).lower(), "owner": str(other.pk)}
    ).json()
    assert listing["count"] == 1
    assert [row["id"] for row in listing["results"]] == [str(own.id)]
    for method, suffix, data in DETAIL_REQUESTS:
        call = getattr(authenticated_client, method)
        responses = [
            call(f"{COLLECTION}{pk}/{suffix}", data, format="json")
            for pk in [foreign.id, uuid4()]
        ]
        assert [response.status_code for response in responses] == [404, 404]
        assert responses[0].json() == responses[1].json()
    foreign.refresh_from_db()
    assert foreign.notes == ""
    assert foreign.events.count() == 1 + archived


def test_session_and_csrf_for_every_route(user):
    item = services.create_opportunity(user, {"title": "Developer"})
    routes = [
        (method, f"{COLLECTION}{item.id}/{suffix}", data)
        for method, suffix, data in DETAIL_REQUESTS
    ]
    routes += [("get", COLLECTION, None), ("post", COLLECTION, {"title": "New"})]
    client = APIClient(enforce_csrf_checks=True)
    for method, url, data in routes:
        assert getattr(client, method)(url, data, format="json").status_code == 403
    client.force_login(user)
    for method, url, data in routes:
        response = getattr(client, method)(url, data, format="json")
        if method == "get":
            assert response.status_code == 200
        else:
            assert response.status_code == 403
            assert "CSRF" in response.data["detail"]
    assert item.events.count() == 1
    client.get(reverse("headless:browser:account:current_session"))
    response = client.patch(
        f"{COLLECTION}{item.id}/",
        {"notes": "Verified"},
        format="json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert response.status_code == 200 and response.data["notes"] == "Verified"


@pytest.mark.parametrize(
    "key",
    [
        "id",
        "owner",
        "owner_id",
        "events",
        "event_type",
        "previous_status",
        "new_status",
        "recorded_at",
        "archived_at",
        "archived",
        "created_at",
        "updated_at",
        "unknown",
    ],
)
def test_forged_fields_reject_entire_request(authenticated_client, user, key):
    item = services.create_opportunity(user, {"title": "Original"})
    detail = f"{COLLECTION}{item.id}/"
    for method, url in [("post", COLLECTION), ("patch", detail)]:
        response = getattr(authenticated_client, method)(
            url, {"title": "Changed", key: "forged"}, format="json"
        )
        assert response.status_code == 400
        assert key in response.data
    item.refresh_from_db()
    assert JobOpportunity.objects.count() == item.events.count() == 1
    assert item.title == "Original"


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("title", ""),
        ("title", " \n\t "),
        ("title", "x" * 256),
        ("title", 100),
        ("title", None),
        ("employer_name", {}),
        ("employer_name", "e" * 256),
        ("source", "s" * 256),
        ("location", "l" * 256),
        ("employment_terms", "e" * 256),
        ("salary_text", "s" * 256),
        ("description", "x" * 20001),
        ("notes", "x" * 20001),
        ("notes", "bad\x00text"),
        ("notes", None),
        ("work_mode", "OFFSITE"),
        ("work_mode", None),
        ("status", "UNKNOWN"),
        ("status", ""),
        ("status", None),
        ("applied_on", "2026-02-30"),
        ("applied_on", "2026-03-29T23:00:00Z"),
        ("applied_on", False),
        ("applied_on", ""),
        ("posting_url", "javascript:alert(1)"),
        ("posting_url", "data:text/html,test"),
        ("posting_url", "ftp://example.com/file"),
        ("posting_url", "//example.com/path"),
        ("posting_url", "https:///path"),
        ("posting_url", "example.com"),
        ("posting_url", "https://example.com/" + "x" * 2000),
    ],
)
def test_invalid_input_returns_field_error_before_persistence(
    authenticated_client, key, value
):
    response = authenticated_client.post(
        COLLECTION,
        {"title": "Developer", "status": "APPLIED", key: value},
        format="json",
    )
    assert response.status_code == 400 and key in response.data
    assert not JobOpportunity.objects.exists()


def test_missing_title_invalid_body_and_unsupported_methods(authenticated_client, user):
    assert authenticated_client.post(COLLECTION, {}, format="json").status_code == 400
    assert authenticated_client.post(COLLECTION, [1], format="json").status_code == 400
    item = services.create_opportunity(user, {"title": "Developer"})
    detail = f"{COLLECTION}{item.id}/"
    for action in ["archive/", "restore/"]:
        assert (
            authenticated_client.post(
                detail + action, {"archived_at": None}, format="json"
            ).status_code
            == 400
        )
    for method in ["post", "patch", "delete"]:
        assert (
            getattr(authenticated_client, method)(detail + "events/").status_code == 405
        )
    assert authenticated_client.delete(detail + "events/1/").status_code == 404
    assert (
        authenticated_client.put(
            detail, {"title": "Replaced"}, format="json"
        ).status_code
        == 405
    )
    assert item.events.count() == 1


@pytest.mark.parametrize("method", ["post", "patch"])
@pytest.mark.parametrize(
    ("fragment", "error_key", "message"),
    [
        (rb'"applied_on":"\ud800"', "applied_on", "Enter valid Unicode text."),
        (rb'"applied_on":"\u0000"', "applied_on", "Null characters are not allowed."),
        (rb'"field\udfff":true', "non_field_errors", "Invalid field name."),
        (rb'"field\u0000":true', "non_field_errors", "Invalid field name."),
    ],
    ids=["date-surrogate", "date-null", "key-surrogate", "key-null"],
)
def test_malformed_strings_return_json_without_writing(
    authenticated_client, user, method, fragment, error_key, message
):
    url = COLLECTION
    if method == "patch":
        item = services.create_opportunity(user, {"title": "Original"})
        url += f"{item.id}/"
    before = list(JobOpportunity.objects.values())
    history = list(OpportunityEvent.objects.values())
    body = b'{"title":"Changed","status":"OFFER",' + fragment + b"}"
    # Inspect the rendered HTTP status even if Django handles an exception.
    authenticated_client.raise_request_exception = False
    response = authenticated_client.generic(
        method.upper(), url, body, content_type="application/json"
    )
    assert list(JobOpportunity.objects.values()) == before
    assert list(OpportunityEvent.objects.values()) == history
    assert response.status_code == 400
    assert response.json() == {error_key: [message]}


def test_malformed_key_preserves_other_field_errors(authenticated_client):
    response = authenticated_client.post(
        COLLECTION,
        rb'{"title":42,"\ud800":true,"non_field_errors":0,"r\u00e9sum\u00e9":""}',
        content_type="application/json",
    )
    assert response.status_code == 400
    assert response.json() == {
        "title": ["Enter a string."],
        "non_field_errors": ["Invalid field name.", "This field cannot be written."],
        "résumé": ["This field cannot be written."],
    }


def test_valid_unicode_pair_and_multiline_text_round_trip(authenticated_client):
    response = authenticated_client.post(
        COLLECTION,
        rb'{"title":"  Caf\u00e9  ","notes":" First line\n\ud83d\udcc5\n "}',
        content_type="application/json",
    )
    assert response.status_code == 201
    detail = authenticated_client.get(f"{COLLECTION}{response.json()['id']}/").json()
    assert detail["title"] == "Café"
    assert detail["notes"] == " First line\n📅\n "
