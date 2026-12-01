"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { Trash2, X } from "lucide-react";
import { permanentlyDeleteLeadAction } from "./actions";

function DeleteLeadButton({ enabled }: { enabled: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={!enabled || pending}
      className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-destructive px-4 text-sm font-semibold text-white transition-colors hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-45"
    >
      <Trash2 aria-hidden="true" className="h-4 w-4" />
      {pending ? "Deleting lead..." : "Permanently delete"}
    </button>
  );
}

export function LeadDeleteMenu({
  leadId,
  leadName,
}: {
  leadId: string;
  leadName: string;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirmOpen) return;

    const previousOverflow = document.body.style.overflow;
    const trigger = menuButtonRef.current;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmOpen(false);
        setConfirmation("");
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      trigger?.focus();
    };
  }, [confirmOpen]);

  const closeConfirmation = () => {
    setConfirmOpen(false);
    setConfirmation("");
  };

  return (
    <>
      <button
        ref={menuButtonRef}
        type="button"
        aria-label={`Delete ${leadName}`}
        title="Delete lead"
        onClick={() => {
          setConfirmation("");
          setConfirmOpen(true);
        }}
        className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-destructive/20 bg-background px-2.5 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 sm:px-3"
      >
        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
        <span className="hidden xl:inline">Delete</span>
      </button>

      {confirmOpen &&
        createPortal(
          <div className="fixed inset-0 z-[110] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-5">
            <button
              type="button"
              aria-label="Cancel lead deletion"
              className="absolute inset-0"
              onClick={closeConfirmation}
            />
            <section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={`delete-lead-title-${leadId}`}
              aria-describedby={`delete-lead-description-${leadId}`}
              className="relative z-10 w-full max-w-md rounded-t-2xl border bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-6"
            >
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-destructive/10 text-destructive">
                  <Trash2 aria-hidden="true" className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2
                    id={`delete-lead-title-${leadId}`}
                    className="text-base font-semibold"
                  >
                    Permanently delete this lead?
                  </h2>
                  <p
                    id={`delete-lead-description-${leadId}`}
                    className="mt-1 break-words text-sm text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">{leadName}</span>{" "}
                    and its lead history will be permanently removed. Linked
                    customers and tasks will be kept.
                  </p>
                </div>
                <button
                  ref={closeButtonRef}
                  type="button"
                  aria-label="Cancel lead deletion"
                  onClick={closeConfirmation}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              </div>

              <form action={permanentlyDeleteLeadAction} className="mt-5 space-y-4">
                <input type="hidden" name="leadId" value={leadId} />
                <label
                  htmlFor={`confirm-delete-${leadId}`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Type <span className="font-semibold text-foreground">{leadName}</span>{" "}
                  to confirm.
                </label>
                <input
                  id={`confirm-delete-${leadId}`}
                  name="confirmName"
                  required
                  autoComplete="off"
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  className="h-10 w-full rounded-lg border bg-background px-3 text-sm outline-none transition-colors focus:border-primary"
                />
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={closeConfirmation}
                    className="h-10 rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-accent"
                  >
                    Cancel
                  </button>
                  <DeleteLeadButton enabled={confirmation.trim() === leadName} />
                </div>
              </form>
            </section>
          </div>,
          document.body,
        )}
    </>
  );
}
