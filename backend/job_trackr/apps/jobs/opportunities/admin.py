# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/opportunities/admin.py

from typing import TypeVar, cast

from django.contrib import admin
from django.contrib.auth.models import AnonymousUser, PermissionsMixin
from django.db.models import Model
from django.http import HttpRequest

from .models import JobOpportunity, OpportunityEvent

ModelT = TypeVar("ModelT", bound=Model)


class ReadOnlyAdmin(admin.ModelAdmin[ModelT]):
    actions = None

    def has_view_permission(
        self, request: HttpRequest, obj: ModelT | None = None
    ) -> bool:
        user = cast(PermissionsMixin | AnonymousUser, request.user)
        return user.has_perm(f"{self.opts.app_label}.view_{self.opts.model_name}")

    def has_add_permission(self, request: HttpRequest) -> bool:
        return False

    def has_change_permission(
        self, request: HttpRequest, obj: ModelT | None = None
    ) -> bool:
        return False

    def has_delete_permission(
        self, request: HttpRequest, obj: ModelT | None = None
    ) -> bool:
        return False


@admin.register(JobOpportunity)
class JobOpportunityAdmin(ReadOnlyAdmin[JobOpportunity]):
    list_display = ("title", "owner", "status", "archived_at", "updated_at")
    list_select_related = ("owner",)
    readonly_fields = ("id", "created_at", "updated_at", "archived_at")


@admin.register(OpportunityEvent)
class OpportunityEventAdmin(ReadOnlyAdmin[OpportunityEvent]):
    event_fields = (
        "event_type",
        "previous_status",
        "new_status",
        "recorded_at",
    )
    readonly_fields = ("id", "recorded_at", "opportunity_uuid")

    def _opportunity_field(self, request: HttpRequest) -> str:
        if self.admin_site.get_model_admin(JobOpportunity).has_view_permission(request):
            return "opportunity"
        return "opportunity_uuid"

    def get_list_display(self, request: HttpRequest) -> tuple[str, ...]:
        return (self._opportunity_field(request), *self.event_fields)

    def get_list_select_related(self, request: HttpRequest) -> tuple[str, ...]:
        return (
            ("opportunity",)
            if self._opportunity_field(request) == "opportunity"
            else ()
        )

    def get_fields(
        self, request: HttpRequest, obj: OpportunityEvent | None = None
    ) -> tuple[str, ...]:
        return (self._opportunity_field(request), *self.event_fields, "id")

    @admin.display(description="Opportunity", ordering="opportunity_id")
    def opportunity_uuid(self, obj: OpportunityEvent) -> str:
        return str(obj.opportunity_id)
