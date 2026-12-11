# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/users/tests/test_account_deletion.py

import pytest
from django.db import transaction

from apps.jobs.models import JobOpportunity, OpportunityEvent
from apps.jobs.opportunities import services
from apps.tests.concurrency import run_contending_writes
from apps.users.models import User
from apps.users.tests.factories.user import UserFactory

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.mark.parametrize("bulk", [False, True], ids=["instance", "queryset"])
@pytest.mark.parametrize(
    "operation", ["status", "archive", "restore", "delete", "create"]
)
def test_delete_account_waits_for_opportunity_write(bulk, operation):
    owner = UserFactory()
    extra_owner = UserFactory()
    retained = services.create_opportunity(UserFactory(), {"title": "Retained"})
    item = services.create_opportunity(owner, {"title": "Engineer"})
    archived = services.create_opportunity(extra_owner, {"title": "Archived"})
    services.set_archived(extra_owner, archived.pk, archived=True)
    if operation == "restore":
        services.set_archived(owner, item.pk, archived=True)
    owner_id = owner.pk

    def mutate():
        if operation == "status":
            services.update_opportunity(owner, item.pk, {"status": "OFFER"})
        elif operation in ("archive", "restore"):
            services.set_archived(owner, item.pk, archived=operation == "archive")
        elif operation == "create":
            services.create_opportunity(owner, {"title": "Another role"})
        else:
            services.delete_opportunity(owner, item.pk)

    def delete_accounts():
        if bulk:
            return User.objects.filter(pk__in=[owner_id, extra_owner.pk]).delete()
        return User.objects.get(pk=owner_id).delete()

    run_contending_writes(mutate, delete_accounts)
    assert not User.objects.filter(pk=owner_id).exists()
    assert User.objects.filter(pk=extra_owner.pk).exists() is not bulk
    expected_ids = {retained.pk} if bulk else {retained.pk, archived.pk}
    assert set(JobOpportunity.objects.values_list("pk", flat=True)) == expected_ids
    assert (
        set(OpportunityEvent.objects.values_list("opportunity_id", flat=True))
        == expected_ids
    )


@pytest.mark.parametrize("operation", ["patch", "create"])
def test_opportunity_write_waiting_for_account_deletion_fails_cleanly(operation):
    owner = UserFactory()
    item = services.create_opportunity(owner, {"title": "Engineer"})

    def mutate():
        if operation == "patch":
            return services.update_opportunity(owner, item.pk, {"status": "OFFER"})
        return services.create_opportunity(owner, {"title": "Another role"})

    with pytest.raises(JobOpportunity.DoesNotExist):
        run_contending_writes(lambda: User.objects.filter(pk=owner.pk).delete(), mutate)
    assert not User.objects.filter(pk=owner.pk).exists()
    assert not JobOpportunity.objects.exists()
    assert not OpportunityEvent.objects.exists()


@pytest.mark.parametrize("bulk", [False, True], ids=["instance", "queryset"])
def test_account_deletion_rolls_back_with_surrounding_transaction(bulk):
    owner = UserFactory()
    opportunity = services.create_opportunity(owner, {"title": "Engineer"})
    events = list(opportunity.events.all())
    owner_id = owner.pk

    with pytest.raises(RuntimeError, match="abort deletion"), transaction.atomic():
        if bulk:
            User.objects.filter(pk=owner_id).delete()
        else:
            owner.delete()
        assert not OpportunityEvent.objects.exists()
        raise RuntimeError("abort deletion")

    assert User.objects.filter(pk=owner_id).exists()
    assert list(opportunity.events.all()) == events


def test_base_manager_honors_the_selected_accounts():
    selected, retained = UserFactory.create_batch(2)
    item = services.create_opportunity(selected, {"title": "Selected"})
    other = services.create_opportunity(retained, {"title": "Retained"})
    account_ids = User._base_manager.filter(job_opportunities__title="Selected")

    run_contending_writes(
        lambda: services.set_archived(selected, item.pk, archived=True),
        account_ids.delete,
    )

    assert list(User.objects.all()) == [retained]
    assert list(JobOpportunity.objects.all()) == [other]
    assert list(OpportunityEvent.objects.values_list("opportunity_id", flat=True)) == [
        other.pk
    ]
