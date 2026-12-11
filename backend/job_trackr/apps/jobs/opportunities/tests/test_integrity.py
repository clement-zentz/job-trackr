# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/tests/test_integrity.py

from datetime import date
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction

from apps.jobs.opportunities import services
from apps.jobs.opportunities.models import JobOpportunity, OpportunityEvent
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    "values",
    [
        {"title": ""},
        {"title": "   "},
        {"title": "\t"},
        {"title": "\u00a0"},
        {"title": "Developer\u2007"},
        {"title": "\tDeveloper"},
        {"title": "Developer "},
        {"status": "UNKNOWN"},
        {"status": None},
        {"work_mode": "unknown"},
        {"work_mode": None},
        {"applied_on": date(2026, 1, 1)},
        {"owner": None},
    ],
)
def test_database_rejects_invalid_opportunity(values):
    fields = {"owner": UserFactory(), "title": "Developer", **values}
    with pytest.raises(IntegrityError), transaction.atomic():
        JobOpportunity.objects.create(**fields)


@pytest.mark.parametrize(
    ("kind", "previous", "new"),
    [
        ("CREATED", None, None),
        ("CREATED", "SAVED", "SAVED"),
        ("CREATED", None, "UNKNOWN"),
        ("STATUS_CHANGED", None, None),
        ("STATUS_CHANGED", None, "APPLIED"),
        ("STATUS_CHANGED", "SAVED", None),
        ("STATUS_CHANGED", "APPLIED", "APPLIED"),
        ("STATUS_CHANGED", "UNKNOWN", "APPLIED"),
        ("STATUS_CHANGED", "SAVED", ""),
        ("ARCHIVED", "SAVED", None),
        ("ARCHIVED", None, "APPLIED"),
        ("UNARCHIVED", None, "APPLIED"),
        ("UNARCHIVED", "APPLIED", "SAVED"),
        ("OTHER", None, None),
        ("", None, "SAVED"),
    ],
)
def test_database_rejects_invalid_event_shapes(kind, previous, new):
    # Isolate the shape checks from the partial unique constraint on CREATED.
    opportunity = JobOpportunity.objects.create(owner=UserFactory(), title="Developer")
    with pytest.raises(IntegrityError), transaction.atomic():
        OpportunityEvent.objects.create(
            opportunity=opportunity,
            event_type=kind,
            previous_status=previous,
            new_status=new,
        )


def test_database_rejects_duplicate_creation():
    opportunity = services.create_opportunity(UserFactory(), {"title": "Developer"})
    with pytest.raises(IntegrityError), transaction.atomic():
        OpportunityEvent.objects.create(
            opportunity=opportunity, event_type="CREATED", new_status="SAVED"
        )


@pytest.mark.parametrize("operation", ["create", "status", "archive", "restore"])
def test_failed_event_insert_rolls_back_operation(operation):
    owner = UserFactory()
    opportunity = services.create_opportunity(owner, {"title": "Developer"})
    if operation == "restore":
        services.set_archived(owner, opportunity.id, archived=True)
    before = list(JobOpportunity.objects.values())
    history = list(OpportunityEvent.objects.values())

    # Force the actual INSERT to violate a database check in the service transaction.
    insert = OpportunityEvent.objects.create

    def invalid_insert(**fields):
        return insert(**{**fields, "event_type": "UNKNOWN"})

    with (
        patch.object(OpportunityEvent.objects, "create", side_effect=invalid_insert),
        pytest.raises(IntegrityError),
    ):
        if operation == "create":
            services.create_opportunity(owner, {"title": "Second"})
        elif operation == "status":
            services.update_opportunity(
                owner, opportunity.id, {"status": "APPLIED", "notes": "edit"}
            )
        else:
            services.set_archived(
                owner, opportunity.id, archived=operation == "archive"
            )
    assert list(JobOpportunity.objects.values()) == before
    assert list(OpportunityEvent.objects.values()) == history


def test_non_http_writer_uses_same_validation_and_owner_scope():
    owner, other = UserFactory(), UserFactory()
    with pytest.raises(ValidationError):
        services.create_opportunity(
            owner, {"title": "missing owner boundary", "owner": other}
        )
    with pytest.raises(ValidationError):
        services.create_opportunity(
            owner, {"title": "Invalid URL", "posting_url": "ftp://example.com"}
        )
    opportunity = services.create_opportunity(
        owner,
        {"title": "  Developer ", "status": "APPLIED", "applied_on": date(2026, 1, 1)},
    )
    assert opportunity.title == "Developer"
    with pytest.raises(ValidationError):
        services.update_opportunity(owner, opportunity.id, {"status": "SAVED"})
    with pytest.raises(JobOpportunity.DoesNotExist):
        services.update_opportunity(other, opportunity.id, {"notes": "private"})
    with pytest.raises(JobOpportunity.DoesNotExist):
        services.set_archived(other, opportunity.id, archived=True)
    with pytest.raises(JobOpportunity.DoesNotExist):
        services.delete_opportunity(other, opportunity.id)
    opportunity.refresh_from_db()
    assert (opportunity.status, opportunity.notes, opportunity.events.count()) == (
        "APPLIED",
        "",
        1,
    )


def test_account_deletion_cascades_through_archived_and_active_histories():
    owner = UserFactory()
    retained = services.create_opportunity(UserFactory(), {"title": "Other owner"})
    for archived in (True, False):
        item = services.create_opportunity(owner, {"title": "Developer"})
        services.set_archived(owner, item.id, archived=archived)
    owner.delete()
    assert list(JobOpportunity.objects.all()) == [retained]
    assert list(OpportunityEvent.objects.values_list("opportunity_id", flat=True)) == [
        retained.id
    ]


@pytest.mark.parametrize("model", ["opportunity", "event"])
def test_foreign_keys_reject_missing_parents(model):
    with pytest.raises(IntegrityError), transaction.atomic():
        if model == "opportunity":
            JobOpportunity.objects.create(title="Developer", owner_id=-1)
        else:
            OpportunityEvent.objects.create(
                opportunity_id=uuid4(), event_type="CREATED", new_status="SAVED"
            )
        # Django's PostgreSQL foreign keys are initially deferred.
        connection.check_constraints()
