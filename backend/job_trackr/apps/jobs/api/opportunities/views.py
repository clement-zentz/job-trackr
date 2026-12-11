# SPDX-License-Identifier: AGPL-3.0-or-later
# File: backend/job_trackr/apps/jobs/api/opportunities/views.py

from typing import cast
from uuid import UUID

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Q, QuerySet
from django.http import QueryDict
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.permissions import IsAuthenticated
from rest_framework.renderers import JSONRenderer
from rest_framework.request import Request
from rest_framework.response import Response

from apps.jobs.opportunities import services
from apps.jobs.opportunities.models import JobOpportunity
from apps.users.models import User

from .renderers import OpportunityBrowsableRenderer
from .serializers import (
    EventSerializer,
    ListQuerySerializer,
    OpportunitySerializer,
    ReadOnlyOpportunitySerializer,
)


def _write_data(request: Request) -> object:
    data = request.data
    if not isinstance(data, QueryDict):
        return data
    # SessionAuthentication has already checked CSRF. Normalize a blank
    # date only when the form submitted that field.
    fields: dict[str, object] = dict(data.items())
    fields.pop("csrfmiddlewaretoken", None)
    if fields.get("applied_on") == "":
        fields["applied_on"] = None
    return fields


class JobOpportunityViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet[JobOpportunity],
):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]
    renderer_classes = [JSONRenderer, OpportunityBrowsableRenderer]
    serializer_class = OpportunitySerializer
    lookup_value_regex = r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"

    @property
    def owner(self) -> User:
        return cast(User, self.request.user)

    def get_queryset(self) -> QuerySet[JobOpportunity]:
        queryset = JobOpportunity.objects.filter(owner=self.owner)
        if self.action != "list":
            return queryset
        query = ListQuerySerializer(data=self.request.query_params)
        query.is_valid(raise_exception=True)
        filters = query.validated_data
        queryset = queryset.filter(archived_at__isnull=not filters["archived"])
        if "status" in filters:
            queryset = queryset.filter(status=filters["status"])
        if term := filters.get("search"):
            queryset = queryset.filter(
                Q(title__icontains=term)
                | Q(employer_name__icontains=term)
                | Q(location__icontains=term)
            )
        ordering = filters["ordering"]
        return queryset.order_by(ordering, "-id" if ordering.startswith("-") else "id")

    def handle_exception(self, exc: Exception) -> Response:
        if isinstance(exc, DjangoValidationError):
            exc = serializers.ValidationError(exc.message_dict)
        elif isinstance(exc, JobOpportunity.DoesNotExist):
            exc = NotFound()
        return super().handle_exception(exc)

    def create(self, request: Request, **kwargs: object) -> Response:
        opportunity = services.create_opportunity(self.owner, _write_data(request))
        return Response(
            self.get_serializer(opportunity).data, status=status.HTTP_201_CREATED
        )

    def partial_update(self, request: Request, pk: str, **kwargs: object) -> Response:
        opportunity = services.update_opportunity(
            self.owner, UUID(pk), _write_data(request)
        )
        return Response(self.get_serializer(opportunity).data)

    def destroy(self, request: Request, pk: str, **kwargs: object) -> Response:
        services.delete_opportunity(self.owner, UUID(pk))
        return Response(status=status.HTTP_204_NO_CONTENT)

    def _set_archived(self, request: Request, pk: str, *, archived: bool) -> Response:
        if _write_data(request) != {}:
            self.get_object()
            raise serializers.ValidationError(
                {"non_field_errors": ["This action accepts no fields."]}
            )
        opportunity = services.set_archived(self.owner, UUID(pk), archived=archived)
        return Response(self.get_serializer(opportunity).data)

    @action(
        detail=True, methods=["post"], serializer_class=ReadOnlyOpportunitySerializer
    )
    def archive(self, request: Request, pk: str, **kwargs: object) -> Response:
        return self._set_archived(request, pk, archived=True)

    @action(
        detail=True, methods=["post"], serializer_class=ReadOnlyOpportunitySerializer
    )
    def restore(self, request: Request, pk: str, **kwargs: object) -> Response:
        return self._set_archived(request, pk, archived=False)

    @action(
        detail=True,
        methods=["get"],
        serializer_class=EventSerializer,
    )
    def events(self, request: Request, pk: str, **kwargs: object) -> Response:
        events = self.get_object().events.all()
        paginator = self.paginator
        assert paginator is not None
        page = paginator.paginate_queryset(events, request, view=self)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)
