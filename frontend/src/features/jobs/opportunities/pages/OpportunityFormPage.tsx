// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/pages/OpportunityFormPage.tsx

import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { OpportunityForm } from "../components/OpportunityForm";
import { OpportunityRecord } from "../components/OpportunityRecord";
import { heading, linkStyle, listPath, panel } from "../presentation";
import { detailQuery } from "../queries";
import type { Opportunity } from "../types";

export function OpportunityFormPage() {
  const id = useParams().id?.toLowerCase();
  const { search } = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const back = id ? `${listPath}/${id}${search}` : listPath + search;
  const onCancel = () => navigate(back);
  function onSaved(item: Opportunity) {
    // Only seed a new detail while the submitting form is still mounted.
    if (!id) client.setQueryData(detailQuery(item.id).queryKey, item);
    navigate(`${listPath}/${item.id}${search}`, {
      replace: true,
      state: { notice: id ? "Opportunity updated." : "Opportunity created." },
    });
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to={back} className={linkStyle}>
        ← {id ? "Back to opportunity" : "Back to opportunities"}
      </Link>
      <h1 className={heading}>{id ? "Edit opportunity" : "New opportunity"}</h1>
      {!id && (
        <p className="text-sm text-slate-600">
          Only the opportunity title is required.
        </p>
      )}
      <div className={`${panel} p-5 sm:p-7`}>
        {id ? (
          <OpportunityRecord key={id} id={id}>
            {(item, pending) => (
              <OpportunityForm
                mode="details"
                item={item}
                pending={pending}
                onCancel={onCancel}
                onSaved={onSaved}
              />
            )}
          </OpportunityRecord>
        ) : (
          <OpportunityForm
            mode="create"
            onCancel={onCancel}
            onSaved={onSaved}
          />
        )}
      </div>
    </div>
  );
}
