# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/users/admin.py

from collections.abc import Sequence
from typing import Any, cast

from django.contrib import admin
from django.contrib.admin.actions import delete_selected
from django.contrib.admin.utils import NestedObjects, quote
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin
from django.db import router, transaction
from django.db.models import Model, QuerySet
from django.http import HttpRequest, HttpResponse
from django.urls import NoReverseMatch, reverse
from django.utils.html import format_html
from django.utils.text import capfirst
from django.utils.translation import gettext_lazy as _

from apps.jobs.opportunities.models import JobOpportunity, OpportunityEvent

from .models import AccountQuerySet, User

OPPORTUNITY_MODELS = (JobOpportunity, OpportunityEvent)


@admin.register(User)
class UserAdmin(BaseUserAdmin[User]):
    actions = ("delete_selected",)

    @admin.action(
        permissions=["delete"],
        description=_("Delete selected %(verbose_name_plural)s"),
    )
    def delete_selected(
        self, request: HttpRequest, queryset: QuerySet[User]
    ) -> HttpResponse | None:
        if not request.POST.get("post"):
            return delete_selected(self, request, queryset)
        using = router.db_for_write(self.model)
        with transaction.atomic(using=using):
            accounts = cast(AccountQuerySet, queryset).lock_for_deletion(using)
            return delete_selected(self, request, accounts)

    def get_deleted_objects(
        self, objs: Sequence[User] | QuerySet[User], request: HttpRequest
    ) -> tuple[list[Any], dict[str, int], set[str], list[str]]:
        using = (
            objs.db if isinstance(objs, QuerySet) else router.db_for_write(self.model)
        )
        if not isinstance(objs, QuerySet) and request.method == "POST":
            # Django's individual delete view already holds a transaction.
            accounts = User.objects.get_queryset().filter(
                pk__in=[obj.pk for obj in objs]
            )
            objs = accounts.lock_for_deletion(using)
        collector = NestedObjects(using=using, origin=objs)
        collector.collect(objs)
        missing: set[str] = set()

        def display(obj: Model) -> str:
            model = type(obj)
            opts = obj._meta
            label = capfirst(opts.verbose_name)
            registered = self.admin_site.is_registered(model)
            model_admin = self.admin_site.get_model_admin(model) if registered else None
            # These records can be removed only as part of the account
            # cascade. View permission still controls their labels.
            if isinstance(obj, OPPORTUNITY_MODELS):
                if model_admin is None or not model_admin.has_view_permission(
                    request, obj
                ):
                    return format_html("{} ({})", label, _("restricted"))
            elif model_admin is not None and not model_admin.has_delete_permission(
                request, obj
            ):
                missing.add(str(opts.verbose_name))
            if model_admin is not None:
                try:
                    url = reverse(
                        f"{self.admin_site.name}:{opts.app_label}_{opts.model_name}_change",
                        args=[quote(obj.pk)],
                    )
                except NoReverseMatch:
                    pass
                else:
                    return format_html('{}: <a href="{}">{}</a>', label, url, obj)
            return format_html("{}: {}", label, obj)

        objects = collector.nested(display)
        protected = [display(obj) for obj in collector.protected]
        model_objs = cast(dict[type[Model], set[Model]], collector.model_objs)
        counts = {
            str(model._meta.verbose_name_plural): len(records)
            for model, records in model_objs.items()
        }
        return objects, counts, missing, protected
