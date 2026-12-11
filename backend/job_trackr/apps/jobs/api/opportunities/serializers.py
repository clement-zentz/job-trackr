# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/serializers.py

from rest_framework import serializers

from apps.jobs.opportunities.choices import OpportunityStatus
from apps.jobs.opportunities.models import JobOpportunity, OpportunityEvent
from apps.jobs.opportunities.services import EDITABLE_FIELDS


class OpportunitySerializer(serializers.ModelSerializer[JobOpportunity]):
    """Expose the resource and its form metadata. Services own persistence."""

    def save(self, **kwargs: object) -> JobOpportunity:
        raise NotImplementedError("Use the transactional opportunity services.")

    class Meta:
        model = JobOpportunity
        fields = ("id", *EDITABLE_FIELDS, "archived_at", "created_at", "updated_at")
        read_only_fields: tuple[str, ...] = (
            "id",
            "archived_at",
            "created_at",
            "updated_at",
        )


class ReadOnlyOpportunitySerializer(OpportunitySerializer):
    class Meta(OpportunitySerializer.Meta):
        read_only_fields = OpportunitySerializer.Meta.fields


class EventSerializer(serializers.ModelSerializer[OpportunityEvent]):
    class Meta:
        model = OpportunityEvent
        fields = ("event_type", "previous_status", "new_status", "recorded_at")
        read_only_fields = fields


class ListQuerySerializer(serializers.Serializer[dict[str, object]]):
    archived = serializers.BooleanField(default=False)
    status = serializers.ChoiceField(choices=OpportunityStatus.choices, required=False)
    search = serializers.CharField(required=False, allow_blank=True)
    ordering = serializers.ChoiceField(
        choices=["-updated_at", "updated_at"], default="-updated_at"
    )
