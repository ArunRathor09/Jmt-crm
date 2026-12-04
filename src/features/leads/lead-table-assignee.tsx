"use client";

import { useState } from "react";
import { assignLeadAction } from "./actions";
import { LeadAssigneePicker } from "./lead-assignee-picker";

export function LeadTableAssignee({
  leadId,
  leadName,
  assignedTo,
  assignedToName,
}: {
  leadId: string;
  leadName: string;
  assignedTo: string | null;
  assignedToName: string | null;
}) {
  const [editing, setEditing] = useState(false);

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={`Change owner for ${leadName}`}
        className={`max-w-44 truncate rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${assignedToName ? "font-medium" : "text-muted-foreground"}`}
      >
        {assignedToName ?? "Unassigned"}
      </button>
    );
  }

  return (
    <form action={assignLeadAction}>
      <input type="hidden" name="leadId" value={leadId} />
      <LeadAssigneePicker
        id={`table-assignee-${leadId}`}
        name="assignedTo"
        initialId={assignedTo ?? ""}
        initialName={assignedToName ?? "Unassigned"}
        leadId={leadId}
        submitOnSelect
        label={`Change owner for ${leadName}`}
        className="field-control h-9 w-44 max-w-full px-2.5 text-xs outline-none"
      />
    </form>
  );
}
