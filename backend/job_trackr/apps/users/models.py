# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/users/models.py

from typing import TYPE_CHECKING, Any, ClassVar, cast

from django.contrib.auth.models import AbstractUser, UserManager
from django.db import NotSupportedError, models, router, transaction
from django.db.models.deletion import Collector

if TYPE_CHECKING:
    from django.db.models.fields.related_descriptors import RelatedManager

    from apps.jobs.opportunities.models import JobOpportunity


class AccountQuerySet(models.QuerySet["User"]):
    _db: str | None
    _hints: dict[str, models.Model]

    def lock_for_deletion(self, using: str) -> "AccountQuerySet":
        # Lock only the selected account rows, even when the selection joins
        # other tables. Keep the locked IDs fixed for the subsequent cascade.
        selected = self.using(using).order_by().values("pk")
        selected.query.select_for_update = False
        accounts = self.model.objects.get_queryset().using(using)
        locked_ids = list(
            accounts.filter(pk__in=selected)
            .order_by("pk")
            .select_for_update()
            .values_list("pk", flat=True)
        )
        return accounts.filter(pk__in=locked_ids)

    def delete(self) -> tuple[int, dict[str, int]]:
        # Keep Django's queryset deletion restrictions before taking locks.
        if self.query.combinator:
            raise NotSupportedError(
                f"Calling QuerySet.delete() after {self.query.combinator}() is not supported."
            )
        if self.query.is_sliced:
            raise TypeError("Cannot use 'limit' or 'offset' with delete().")
        if self.query.distinct_fields:
            raise TypeError("Cannot call delete() after .distinct(*fields).")
        if self.query.has_select_fields:
            raise TypeError("Cannot call delete() after .values() or .values_list()")

        using = self._db or router.db_for_write(self.model, **self._hints)
        with transaction.atomic(using=using):
            accounts = self.lock_for_deletion(using)
            collector = Collector(using=using, origin=self)
            collector.collect(accounts)
            result = collector.delete()
        self._result_cache = None
        return result


class AccountManager(UserManager["User"]):
    _queryset_class = AccountQuerySet

    def get_queryset(self) -> AccountQuerySet:
        return cast(AccountQuerySet, super().get_queryset())


class User(AbstractUser):
    if TYPE_CHECKING:
        job_opportunities: RelatedManager[JobOpportunity]

    objects: ClassVar[AccountManager] = AccountManager()

    class Meta(AbstractUser.Meta):
        base_manager_name = "objects"

    def _normalize_username(self) -> None:
        if isinstance(self.username, str):
            self.username = self.username.lower()

    def full_clean(self, *args: Any, **kwargs: Any) -> None:
        self._normalize_username()
        super().full_clean(*args, **kwargs)

    def save(self, *args: Any, **kwargs: Any) -> None:
        self._normalize_username()
        super().save(*args, **kwargs)

    def delete(
        self, using: str | None = None, keep_parents: bool = False
    ) -> tuple[int, dict[str, int]]:
        using = using or router.db_for_write(type(self), instance=self)
        with transaction.atomic(using=using):
            type(self).objects.get_queryset().filter(pk=self.pk).lock_for_deletion(
                using
            )
            return super().delete(using=using, keep_parents=keep_parents)
