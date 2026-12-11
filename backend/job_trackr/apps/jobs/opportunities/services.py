# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/services.py

from collections.abc import Mapping
from datetime import date, datetime
from uuid import UUID

from django.core.exceptions import ValidationError
from django.db import connection, models, transaction
from django.utils import timezone

from apps.users.models import User

from .choices import EventType, OpportunityStatus
from .models import JobOpportunity, OpportunityEvent

EDITABLE_FIELDS = (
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
    "status",
    "applied_on",
)


def _validated_text(value: object) -> str:
    if not isinstance(value, str):
        raise ValidationError("Enter a string.")
    if "\x00" in value:
        raise ValidationError("Null characters are not allowed.")
    try:
        value.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValidationError("Enter valid Unicode text.") from exc
    return value


def _clean_value(opportunity: JobOpportunity, field_name: str, value: object) -> object:
    if field_name == "applied_on":
        if (
            isinstance(value, datetime)
            or not isinstance(value, (str, date, type(None)))
            or value == ""
        ):
            raise ValidationError("Enter a calendar date or null.")
        if isinstance(value, str):
            _validated_text(value)
    else:
        value = _validated_text(value)
        if field_name not in ("description", "notes"):
            value = value.strip()
            if len(value.splitlines()) > 1:
                raise ValidationError("Enter a single line of text.")

    field = JobOpportunity._meta.get_field(field_name)
    # Every name in EDITABLE_FIELDS identifies a concrete model field.
    assert isinstance(field, models.Field)
    return field.clean(value, opportunity)


def _apply_fields(opportunity: JobOpportunity, data: object) -> list[str]:
    if not isinstance(data, Mapping):
        raise ValidationError({"non_field_errors": "Expected an object."})
    errors: dict[str, list[str]] = {}
    changed = []
    for key, raw in data.items():
        if key not in EDITABLE_FIELDS:
            try:
                field_name = _validated_text(key)
            except ValidationError:
                errors.setdefault("non_field_errors", []).append("Invalid field name.")
            else:
                errors.setdefault(field_name, []).append(
                    "This field cannot be written."
                )
            continue
        try:
            value = _clean_value(opportunity, key, raw)
        except ValidationError as exc:
            errors[key] = exc.messages
            continue
        if value != getattr(opportunity, key):
            setattr(opportunity, key, value)
            changed.append(key)
    if not opportunity.title and "title" not in errors:
        errors["title"] = ["A title is required."]
    if (
        opportunity.status == OpportunityStatus.SAVED
        and opportunity.applied_on is not None
    ):
        errors.setdefault(
            "applied_on", ["A saved opportunity cannot have an application date."]
        )
    if errors:
        raise ValidationError(errors)
    return changed


def _lock_owner(owner: User) -> None:
    # Account deletion locks the same row FOR UPDATE before collecting its
    # cascade. Take a compatible lock for independent writes by this owner.
    # A deferred foreign key alone would only lock the owner at commit time.
    table = connection.ops.quote_name(User._meta.db_table)
    column = User._meta.pk.column
    assert column is not None
    pk = connection.ops.quote_name(column)
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT 1 FROM {table} WHERE {pk} = %s FOR KEY SHARE", [owner.pk]
        )
        if cursor.fetchone() is None:
            raise JobOpportunity.DoesNotExist


def _lock(owner: User, opportunity_id: UUID) -> JobOpportunity:
    _lock_owner(owner)
    return (
        JobOpportunity.objects.filter(owner=owner)
        .select_for_update()
        .get(pk=opportunity_id)
    )


@transaction.atomic
def create_opportunity(owner: User, data: object) -> JobOpportunity:
    opportunity = JobOpportunity(owner=owner)
    _apply_fields(opportunity, data)
    _lock_owner(owner)
    opportunity.save(force_insert=True)
    OpportunityEvent.objects.create(
        opportunity=opportunity,
        event_type=EventType.CREATED,
        new_status=opportunity.status,
    )
    return opportunity


@transaction.atomic
def update_opportunity(
    owner: User, opportunity_id: UUID, data: object
) -> JobOpportunity:
    opportunity = _lock(owner, opportunity_id)
    previous = opportunity.status
    changed = _apply_fields(opportunity, data)
    if not changed:
        return opportunity
    opportunity.save(update_fields=[*changed, "updated_at"])
    if opportunity.status != previous:
        OpportunityEvent.objects.create(
            opportunity=opportunity,
            event_type=EventType.STATUS_CHANGED,
            previous_status=previous,
            new_status=opportunity.status,
        )
    return opportunity


@transaction.atomic
def set_archived(
    owner: User, opportunity_id: UUID, *, archived: bool
) -> JobOpportunity:
    opportunity = _lock(owner, opportunity_id)
    if not isinstance(archived, bool):
        raise ValidationError({"archived": "Expected a boolean."})
    if (opportunity.archived_at is not None) != archived:
        opportunity.archived_at = timezone.now() if archived else None
        opportunity.save(update_fields=["archived_at", "updated_at"])
        OpportunityEvent.objects.create(
            opportunity=opportunity,
            event_type=EventType.ARCHIVED if archived else EventType.UNARCHIVED,
        )
    return opportunity


@transaction.atomic
def delete_opportunity(owner: User, opportunity_id: UUID) -> None:
    _lock(owner, opportunity_id).delete()
