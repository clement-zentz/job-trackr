# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/management/commands/tests/test_seed_demo_jobs.py

import pytest
from allauth.account.models import EmailAddress
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.jobs.models import OpportunityEvent
from apps.jobs.opportunities import services
from apps.jobs.opportunities.choices import EventType, OpportunityStatus
from apps.users.models import User


def test_seed_requires_debug(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError, match="DEBUG=True"):
        call_command("seed_demo_jobs", "--reset")


@pytest.mark.django_db
def test_seed_creates_independent_opportunities_and_histories(settings):
    settings.DEBUG = True
    call_command("seed_demo_jobs", "--users", "2", "--opportunities", "15")

    owners = list(User.objects.order_by("username"))
    assert len(owners) == 2
    for owner, count in zip(owners, [8, 7], strict=True):
        assert owner.check_password("demo-password")
        assert EmailAddress.objects.filter(
            user=owner, email=owner.email, primary=True, verified=True
        ).exists()

        opportunities = owner.job_opportunities.all()
        assert opportunities.count() == count
        assert set(opportunities.values_list("status", flat=True)) == set(
            OpportunityStatus.values
        )
        assert opportunities.filter(archived_at__isnull=False).exists()
        referral = opportunities.get(title="Data Engineer 3")
        assert not referral.posting_url
        assert referral.applied_on is None

        offer = opportunities.get(title="Technical Writer 4")
        assert offer.applied_on is not None
        assert offer.archived_at is None
        assert list(
            offer.events.order_by("id").values_list(
                "event_type", "previous_status", "new_status"
            )
        ) == [
            (EventType.CREATED, None, OpportunityStatus.APPLIED),
            (
                EventType.STATUS_CHANGED,
                OpportunityStatus.APPLIED,
                OpportunityStatus.INTERVIEWING,
            ),
            (
                EventType.STATUS_CHANGED,
                OpportunityStatus.INTERVIEWING,
                OpportunityStatus.OFFER,
            ),
            (EventType.ARCHIVED, None, None),
            (EventType.UNARCHIVED, None, None),
        ]
    assert OpportunityEvent.objects.filter(event_type=EventType.CREATED).count() == 15


@pytest.mark.django_db
def test_reset_replaces_only_demo_accounts_and_their_histories(settings):
    settings.DEBUG = True
    unrelated = User.objects.create_user(username="demo_user_42")
    retained = services.create_opportunity(unrelated, {"title": "Keep this"})
    call_command("seed_demo_jobs", "--users", "1", "--opportunities", "7")
    old_owner = User.objects.get(username="demo_user_0")
    old_events = OpportunityEvent.objects.filter(opportunity__owner=old_owner)
    old_event_ids = list(old_events.values_list("pk", flat=True))
    assert old_event_ids

    with pytest.raises(CommandError, match="already exists"):
        call_command("seed_demo_jobs", "--users", "1", "--opportunities", "7")
    assert old_events.exists()

    call_command("seed_demo_jobs", "--reset", "--users", "1", "--opportunities", "3")
    assert not User.objects.filter(pk=old_owner.pk).exists()
    assert not OpportunityEvent.objects.filter(pk__in=old_event_ids).exists()
    assert User.objects.get(username="demo_user_0").job_opportunities.count() == 3
    assert list(unrelated.job_opportunities.all()) == [retained]
    assert retained.events.count() == 1


@pytest.mark.django_db
def test_reset_rolls_back_if_an_unrelated_account_uses_a_demo_name(settings):
    settings.DEBUG = True
    call_command("seed_demo_jobs", "--users", "1", "--opportunities", "1")
    original = User.objects.get(username="demo_user_0")
    unrelated = User.objects.create_user(username="demo_user_1")

    with pytest.raises(CommandError, match="already in use"):
        call_command(
            "seed_demo_jobs", "--reset", "--users", "2", "--opportunities", "2"
        )

    assert original.job_opportunities.get().events.count() == 1
    assert User.objects.get(username="demo_user_1") == unrelated
