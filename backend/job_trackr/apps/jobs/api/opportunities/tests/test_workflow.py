# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/tests/test_workflow.py

import socket
from datetime import datetime
from uuid import UUID

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.jobs.models import JobOpportunity, OpportunityEvent
from apps.jobs.opportunities import services
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db
COLLECTION = reverse("job-opportunity-list")
TEXT_FIELDS = {
    "title",
    "employer_name",
    "description",
    "notes",
    "posting_url",
    "source",
    "location",
    "work_mode",
    "employment_terms",
    "salary_text",
}


@pytest.mark.parametrize(
    "stage",
    [None, "APPLIED", "INTERVIEWING", "OFFER", "ACCEPTED", "REJECTED", "WITHDRAWN"],
)
def test_minimal_and_retrospective_entries(authenticated_client, user, stage):
    payload = {"title": " Developer "}
    if stage:
        payload["status"] = stage
    response = authenticated_client.post(COLLECTION, payload, format="json")
    assert response.status_code == 201
    data = response.json()
    assert set(data) == TEXT_FIELDS | {
        "id",
        "status",
        "applied_on",
        "archived_at",
        "created_at",
        "updated_at",
    }
    assert UUID(data["id"]).version == 7
    assert JobOpportunity.objects.get(pk=data["id"]).owner == user
    assert data["title"] == "Developer"
    assert all(data[key] == "" for key in TEXT_FIELDS - {"title"})
    assert data["applied_on"] is data["archived_at"] is None
    assert data["status"] == (stage or "SAVED")
    assert timezone.is_aware(datetime.fromisoformat(data["created_at"]))
    assert timezone.is_aware(datetime.fromisoformat(data["updated_at"]))
    detail = f"{COLLECTION}{data['id']}/"
    assert authenticated_client.get(detail).json() == data
    history = authenticated_client.get(detail + "events/").json()
    assert history["count"] == 1
    (event,) = history["results"]
    assert set(event) == {"event_type", "previous_status", "new_status", "recorded_at"}
    assert (event["event_type"], event["previous_status"], event["new_status"]) == (
        "CREATED",
        None,
        data["status"],
    )
    assert timezone.is_aware(datetime.fromisoformat(event["recorded_at"]))


@pytest.mark.parametrize(
    "url", ["http://example.com/vacancy", "https://example.com/jobs?q=dev"]
)
def test_all_fields_reusable_and_url_never_fetched(
    authenticated_client, monkeypatch, url
):
    def offline(*args, **kwargs):
        pytest.fail("Saving an opportunity made an outbound request")

    monkeypatch.setattr(socket, "getaddrinfo", offline)
    monkeypatch.setattr(socket.socket, "connect", offline)
    payload = {
        "title": "Developer",
        "employer_name": "Acme",
        "location": "Paris",
        "source": "Referral",
        "employment_terms": "Part-time",
        "salary_text": "€50–60k",
        "work_mode": "HYBRID",
        "posting_url": url,
        "description": "First line\nSecond line\n",
        "notes": " <b>Private notes</b>\n ",
        "status": "OFFER",
        "applied_on": "2026-03-29",
    }
    padded = {
        **payload,
        **{key: f" {payload[key]} " for key in TEXT_FIELDS - {"description", "notes"}},
    }
    ids = set()
    for _ in range(2):
        response = authenticated_client.post(COLLECTION, padded, format="json")
        assert response.status_code == 201
        assert {k: response.data[k] for k in payload} == payload
        ids.add(response.data["id"])
    assert len(ids) == 2


def test_stage_date_corrections_and_no_ops(authenticated_client, user):
    item = services.create_opportunity(user, {"title": "Developer"})
    url = f"{COLLECTION}{item.id}/"

    def patch(fields, expected=200):
        response = authenticated_client.patch(url, fields, format="json")
        assert response.status_code == expected
        return response.json()

    assert "applied_on" in patch({"applied_on": "2026-01-03", "title": "Changed"}, 400)
    assert patch({})["title"] == "Developer"
    for stage in ["REJECTED", "INTERVIEWING", "ACCEPTED", "OFFER"]:
        assert patch({"status": stage})["applied_on"] is None
    assert patch({"applied_on": "2026-01-01"})["status"] == "OFFER"
    assert patch({"applied_on": "2026-01-02"})["status"] == "OFFER"
    assert patch({"applied_on": None})["status"] == "OFFER"
    before = patch({"applied_on": "2026-01-02", "notes": "Follow up"})
    assert "applied_on" in patch({"status": "SAVED", "notes": "Partial change"}, 400)
    for payload in [
        {},
        {"status": "OFFER", "applied_on": "2026-01-02"},
        {"title": " Developer "},
    ]:
        assert patch(payload) == before
    assert patch({"status": "SAVED", "applied_on": None})["status"] == "SAVED"
    assert (
        patch({"status": "APPLIED", "applied_on": "2026-01-03"})["applied_on"]
        == "2026-01-03"
    )
    assert list(
        item.events.order_by("id").values_list("previous_status", "new_status")
    ) == [
        (None, "SAVED"),
        ("SAVED", "REJECTED"),
        ("REJECTED", "INTERVIEWING"),
        ("INTERVIEWING", "ACCEPTED"),
        ("ACCEPTED", "OFFER"),
        ("OFFER", "SAVED"),
        ("SAVED", "APPLIED"),
    ]


def test_archive_edit_restore_history_and_delete(authenticated_client, user):
    item = services.create_opportunity(
        user, {"title": "Developer", "status": "APPLIED"}
    )
    detail = f"{COLLECTION}{item.id}/"
    other = services.create_opportunity(user, {"title": "Other opportunity"})

    def action(name):
        response = authenticated_client.post(detail + name + "/")
        assert response.status_code == 200
        return response.json()

    archived = action("archive")
    assert archived["archived_at"] and archived["status"] == "APPLIED"
    assert datetime.fromisoformat(archived["updated_at"]) > item.updated_at
    assert action("archive") == archived
    assert authenticated_client.get(COLLECTION).data["count"] == 1
    assert authenticated_client.get(COLLECTION, {"archived": "true"}).data[
        "results"
    ] == [archived]
    assert (
        authenticated_client.get(
            detail, {"archived": "false", "status": "SAVED"}
        ).json()
        == archived
    )
    edited = authenticated_client.patch(
        detail, {"notes": "Follow up", "status": "OFFER"}, format="json"
    ).json()
    assert edited["archived_at"] == archived["archived_at"]
    restored = action("restore")
    assert datetime.fromisoformat(restored["updated_at"]) > datetime.fromisoformat(
        edited["updated_at"]
    )
    assert restored["archived_at"] is None and restored["status"] == "OFFER"
    assert action("restore") == restored
    assert authenticated_client.get(COLLECTION).data["count"] == 2
    assert authenticated_client.get(COLLECTION, {"archived": "true"}).data["count"] == 0

    # Tied clocks still expose recording order across page boundaries.
    item.events.update(recorded_at=timezone.now())
    expected = ["UNARCHIVED", "STATUS_CHANGED", "ARCHIVED", "CREATED"]
    for page in [1, 2]:
        history = authenticated_client.get(
            detail + "events/", {"page": page, "page_size": 2}
        ).json()
        assert set(history) == {"count", "next", "previous", "results"}
        assert history["count"] == 4
        assert [e["event_type"] for e in history["results"]] == expected[
            (page - 1) * 2 : page * 2
        ]
    assert authenticated_client.delete(detail).status_code == 204
    assert authenticated_client.get(detail + "events/").status_code == 404
    assert not OpportunityEvent.objects.filter(opportunity_id=item.id).exists()
    assert other.events.count() == 1


@pytest.mark.parametrize("key", ["title", "employer_name", "location"])
def test_combined_owner_archive_status_search_and_pagination(
    authenticated_client, user, key
):
    other = UserFactory()

    def entry(owner, stage="INTERVIEWING", archived=True, match=True):
        fields = {
            "title": "Developer",
            "status": stage,
            key: "Lead at AcMe Group" if match else "Other",
        }
        item = services.create_opportunity(owner, fields)
        services.set_archived(owner, item.id, archived=archived)
        return item

    matches = [entry(user), entry(user)]
    entry(other)
    entry(user, stage="REJECTED")
    entry(user, archived=False)
    entry(user, match=False)
    JobOpportunity.objects.all().update(updated_at=timezone.now())
    query = {
        "search": "aCmE gR",
        "status": "INTERVIEWING",
        "archived": "true",
        "page_size": 1,
    }
    for i, obj in enumerate(sorted(matches, key=lambda x: x.id, reverse=True)):
        response = authenticated_client.get(COLLECTION, {**query, "page": i + 1}).json()
        assert response["count"] == 2
        assert bool(response["next"]) == (i == 0)
        assert bool(response["previous"]) == (i == 1)
        assert [row["id"] for row in response["results"]] == [str(obj.id)]
    first = authenticated_client.get(
        COLLECTION, {**query, "ordering": "updated_at"}
    ).data["results"][0]
    assert first["id"] == str(min(item.id for item in matches))


@pytest.mark.parametrize(
    "params", [{"archived": "sometimes"}, {"status": "pending"}, {"ordering": "owner"}]
)
def test_invalid_list_query(authenticated_client, params):
    assert authenticated_client.get(COLLECTION, params).status_code == 400


def test_creation_metadata_matches_writable_fields(authenticated_client):
    fields = authenticated_client.options(COLLECTION).json()["actions"]["POST"]
    assert fields["title"]["required"]
    assert {key for key, metadata in fields.items() if not metadata["read_only"]} == (
        TEXT_FIELDS | {"applied_on", "status"}
    )
