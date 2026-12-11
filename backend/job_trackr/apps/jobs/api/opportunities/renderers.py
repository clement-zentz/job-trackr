# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/renderers.py

import json
from typing import Any, cast

from django.forms import Form
from rest_framework.generics import GenericAPIView
from rest_framework.renderers import BrowsableAPIRenderer
from rest_framework.request import Request
from rest_framework.serializers import Serializer
from rest_framework.views import APIView

from apps.jobs.opportunities.models import JobOpportunity
from apps.jobs.opportunities.services import EDITABLE_FIELDS


class OpportunityBrowsableRenderer(BrowsableAPIRenderer):
    def get_raw_data_form(
        self, data: Any, view: APIView, method: str, request: Request
    ) -> Form | None:
        form = super().get_raw_data_form(data, view, method, request)
        if form is None or method not in ("POST", "PATCH"):
            return form

        # DRF seeds PATCH from the full response and POST from serializer
        # initials. Start PATCH empty and include only required POST fields.
        initial = {}
        if method == "POST":
            serializer = cast(
                Serializer[JobOpportunity],
                cast(GenericAPIView[JobOpportunity], view).get_serializer(),
            )
            initial = {
                name: field.get_initial()
                for name, field in serializer.fields.items()
                if name in EDITABLE_FIELDS and field.required and not field.read_only
            }
        form.initial["_content"] = json.dumps(initial, indent=4)
        return form
