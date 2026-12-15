# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/models.py

from typing import TYPE_CHECKING

from django.conf import settings
from django.core.validators import MaxLengthValidator, URLValidator
from django.db import models
from django.db.models import F, Q

from apps.common.uuid import uuid7_default

from .choices import EventType, OpportunityStatus, WorkMode

if TYPE_CHECKING:
    from uuid import UUID

    from django.db.models.fields.related_descriptors import RelatedManager

# Match Python's str.strip() even when PostgreSQL's locale excludes spaces
# such as NBSP from its POSIX whitespace class.
TITLE_WHITESPACE = (
    r"[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680"
    r"\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]"
)


class JobOpportunity(models.Model):
    if TYPE_CHECKING:
        owner_id: int
        events: RelatedManager["OpportunityEvent"]

    id = models.UUIDField(primary_key=True, default=uuid7_default, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="job_opportunities",
        db_index=False,
    )
    title = models.CharField(max_length=255)
    employer_name = models.CharField(max_length=255, blank=True)
    description = models.TextField(
        max_length=20_000, blank=True, validators=[MaxLengthValidator(20_000)]
    )
    notes = models.TextField(
        max_length=20_000, blank=True, validators=[MaxLengthValidator(20_000)]
    )
    posting_url = models.URLField(
        max_length=2000,
        blank=True,
        validators=[URLValidator(schemes=["http", "https"])],
    )
    source = models.CharField(max_length=255, blank=True)
    location = models.CharField(max_length=255, blank=True)
    work_mode = models.CharField(max_length=10, choices=WorkMode.choices, blank=True)
    employment_terms = models.CharField(max_length=255, blank=True)
    salary_text = models.CharField(max_length=255, blank=True)
    status = models.CharField(
        max_length=16,
        choices=OpportunityStatus.choices,
        default=OpportunityStatus.SAVED,
    )
    applied_on = models.DateField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "job_opportunity"
        verbose_name_plural = "job opportunities"
        ordering = ["-updated_at", "-id"]
        constraints = [
            models.CheckConstraint(
                condition=~Q(title="")
                & ~Q(title__regex=rf"^{TITLE_WHITESPACE}|{TITLE_WHITESPACE}$"),
                name="opp_title_trimmed_nonblank",
            ),
            models.CheckConstraint(
                condition=Q(status__in=OpportunityStatus.values),
                name="opp_valid_status",
            ),
            models.CheckConstraint(
                condition=Q(work_mode__in=["", *WorkMode.values]),
                name="opp_valid_work_mode",
            ),
            models.CheckConstraint(
                condition=~Q(status=OpportunityStatus.SAVED)
                | Q(applied_on__isnull=True),
                name="opp_saved_without_date",
            ),
        ]
        indexes = [
            models.Index(
                fields=["owner", "-updated_at", "-id"],
                condition=Q(archived_at__isnull=True),
                name="opp_active_recent_idx",
            ),
            models.Index(
                fields=["owner", "-updated_at", "-id"],
                condition=Q(archived_at__isnull=False),
                name="opp_archived_recent_idx",
            ),
            models.Index(
                fields=["owner", "status", "-updated_at", "-id"],
                name="opp_status_recent_idx",
            ),
        ]

    def __str__(self) -> str:
        return self.title


class OpportunityEvent(models.Model):
    if TYPE_CHECKING:
        opportunity_id: UUID

    id = models.BigAutoField(primary_key=True)
    opportunity = models.ForeignKey(
        JobOpportunity, on_delete=models.CASCADE, related_name="events", db_index=False
    )
    event_type = models.CharField(max_length=16, choices=EventType.choices)
    previous_status = models.CharField(
        max_length=16, choices=OpportunityStatus.choices, null=True, blank=True
    )
    new_status = models.CharField(
        max_length=16, choices=OpportunityStatus.choices, null=True, blank=True
    )
    recorded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "opportunity_event"
        ordering = ["-id"]
        indexes = [
            models.Index(fields=["opportunity", "-id"], name="opp_event_timeline_idx")
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["opportunity"],
                condition=Q(event_type=EventType.CREATED),
                name="opp_single_creation",
            ),
            models.CheckConstraint(
                condition=Q(previous_status__isnull=True)
                | Q(previous_status__in=OpportunityStatus.values),
                name="opp_event_valid_previous",
            ),
            models.CheckConstraint(
                condition=Q(new_status__isnull=True)
                | Q(new_status__in=OpportunityStatus.values),
                name="opp_event_valid_new",
            ),
            models.CheckConstraint(
                condition=(
                    Q(
                        event_type=EventType.CREATED,
                        previous_status__isnull=True,
                        new_status__isnull=False,
                    )
                    | (
                        Q(
                            event_type=EventType.STATUS_CHANGED,
                            previous_status__isnull=False,
                            new_status__isnull=False,
                        )
                        & ~Q(previous_status=F("new_status"))
                    )
                    | Q(
                        event_type__in=[EventType.ARCHIVED, EventType.UNARCHIVED],
                        previous_status__isnull=True,
                        new_status__isnull=True,
                    )
                ),
                name="opp_event_valid_shape",
            ),
        ]
