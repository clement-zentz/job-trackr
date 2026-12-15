# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/models.py

"""Model exports for the jobs app."""

from apps.jobs.opportunities.models import JobOpportunity, OpportunityEvent

__all__ = ["JobOpportunity", "OpportunityEvent"]
