# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/management/commands/seed_demo_jobs.py

from datetime import timedelta
from typing import Any

from allauth.account.models import EmailAddress
from django.conf import settings
from django.contrib.auth.models import Group
from django.core.management.base import BaseCommand, CommandError, CommandParser
from django.db import transaction
from django.utils import timezone

from apps.jobs.opportunities import services
from apps.jobs.opportunities.choices import OpportunityStatus as Stage, WorkMode
from apps.users.models import User

DEMO_GROUP = "JobTrackr demo accounts"
DEMO_USERNAME_PREFIX = "demo_user_"
DEMO_PASSWORD = "demo-password"

SCENARIOS = (
    ("Backend Engineer", (Stage.SAVED,)),
    ("Product Designer", (Stage.SAVED, Stage.APPLIED)),
    ("Data Engineer", (Stage.INTERVIEWING,)),
    ("Technical Writer", (Stage.APPLIED, Stage.INTERVIEWING, Stage.OFFER)),
    ("Site Reliability Engineer", (Stage.INTERVIEWING, Stage.OFFER, Stage.ACCEPTED)),
    ("Mobile Developer", (Stage.APPLIED, Stage.INTERVIEWING, Stage.REJECTED)),
    ("Frontend Developer", (Stage.APPLIED, Stage.WITHDRAWN)),
)


def seed_opportunities(owner: User, count: int) -> None:
    today = timezone.localdate()
    for index in range(count):
        title, stages = SCENARIOS[index % len(SCENARIOS)]
        fields: dict[str, object] = {
            "title": f"{title} {index + 1}",
            "status": stages[0],
        }
        if index % 3 != 2:
            fields.update(
                employer_name="Example Labs",
                location="Paris",
                source="Company careers page",
                work_mode=WorkMode.HYBRID,
                posting_url=f"https://example.com/careers/{index + 1}",
                notes="Prepare questions for the hiring team.",
            )
        if stages[0] == Stage.APPLIED:
            fields["applied_on"] = today - timedelta(days=14 + index % 28)
        opportunity = services.create_opportunity(owner, fields)
        for stage in stages[1:]:
            services.update_opportunity(owner, opportunity.pk, {"status": stage})
        if index % 4 >= 2:
            services.set_archived(owner, opportunity.pk, archived=True)
        if index % 4 == 3:
            services.set_archived(owner, opportunity.pk, archived=False)


class Command(BaseCommand):
    help = "Seed demo users and job opportunities with lifecycle history."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--users", type=int, default=3)
        parser.add_argument("--opportunities", type=int, default=330)
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Replace accounts created by this command and their data.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if not settings.DEBUG:
            raise CommandError("This command can only be run with DEBUG=True.")

        users_count = options["users"]
        opportunities_count = options["opportunities"]
        if users_count <= 0:
            raise CommandError("Users count must be greater than 0.")
        if opportunities_count < users_count:
            raise CommandError("Provide at least one opportunity per demo user.")

        self.seed(users_count, opportunities_count, reset=options["reset"])
        self.stdout.write(
            self.style.SUCCESS(
                f"Created {users_count} demo users and {opportunities_count} opportunities."
            )
        )

    @transaction.atomic
    def seed(self, users_count: int, opportunities_count: int, *, reset: bool) -> None:
        group, _ = Group.objects.get_or_create(name=DEMO_GROUP)
        # Serialize seed runs before checking or replacing the demo accounts.
        group = Group.objects.select_for_update().get(pk=group.pk)
        demo_users = User.objects.filter(
            groups=group,
            username__regex=rf"^{DEMO_USERNAME_PREFIX}[0-9]+$",
            is_staff=False,
            is_superuser=False,
        )
        if reset:
            demo_users.delete()
        elif demo_users.exists():
            raise CommandError(
                "Demo data already exists. Run the command with --reset to replace it."
            )

        usernames = [f"{DEMO_USERNAME_PREFIX}{index}" for index in range(users_count)]
        emails = [f"{username}@example.com" for username in usernames]
        if (
            User.objects.filter(username__in=usernames).exists()
            or User.objects.filter(email__in=emails).exists()
            or EmailAddress.objects.filter(email__in=emails).exists()
        ):
            raise CommandError("A demo username or email is already in use.")

        per_user, extra = divmod(opportunities_count, users_count)
        for index, (username, email) in enumerate(zip(usernames, emails, strict=True)):
            owner = User.objects.create_user(
                username=username,
                email=email,
                password=DEMO_PASSWORD,
                first_name=f"Demo {index + 1}",
                last_name="User",
            )
            owner.groups.add(group)
            EmailAddress.objects.create(
                user=owner, email=email, primary=True, verified=True
            )
            seed_opportunities(owner, per_user + int(index < extra))
