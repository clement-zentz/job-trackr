# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/users/migrations/0002_account_deletion_manager.py

import apps.users.models
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0001_initial'),
    ]

    operations = [
        migrations.AlterModelOptions(
            name='user',
            options={'base_manager_name': 'objects', 'verbose_name': 'user', 'verbose_name_plural': 'users'},
        ),
        migrations.AlterModelManagers(
            name='user',
            managers=[
                ('objects', apps.users.models.AccountManager()),
            ],
        ),
    ]
