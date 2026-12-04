"use client";

import { useState } from "react";
import { ChevronDown, UserRound } from "lucide-react";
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
        title={assignedToName ?? "Unassigned"}
        className={`group relative flex min-h-9 w-52 max-w-full items-center gap-2 overflow-hidden rounded-xl border border-white/60 bg-gradient-to-br from-white/95 via-card/85 to-primary/[0.08] px-2.5 py-1.5 text-left text-xs shadow-sm shadow-primary/10 ring-1 ring-primary/[0.06] backdrop-blur-xl transition duration-200 hover:-translate-y-px hover:border-primary/30 hover:shadow-md hover:shadow-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:border-white/10 dark:from-card/95 dark:via-card/80 dark:to-primary/[0.14] ${assignedToName ? "font-medium" : "text-muted-foreground"}`}
      >
        <span className="pointer-events-none absolute inset-x-2 top-px h-px bg-gradient-to-r from-transparent via-white/90 to-transparent dark:via-white/30" />
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary shadow-inner shadow-white/40">
          <UserRound className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1 whitespace-normal break-words leading-4">{assignedToName ?? "Unassigned"}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-y-0.5" />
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
        autoFocus
        label={`Change owner for ${leadName}`}
        className="field-control h-9 w-44 max-w-full px-2.5 text-xs outline-none"
      />
    </form>
  );
}
