"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { searchLeadAssigneesAction } from "./actions";

type AssigneeOption = { id: string; fullName: string };

export function LeadAssigneePicker({
  id,
  name,
  initialId = "",
  initialName = "",
  leadId,
  filter = false,
  submitOnSelect = false,
  label,
  className = "",
}: {
  id: string;
  name: string;
  initialId?: string;
  initialName?: string;
  leadId?: string;
  filter?: boolean;
  submitOnSelect?: boolean;
  label: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState(initialId);
  const [selectedName, setSelectedName] = useState(initialName);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<AssigneeOption[]>([]);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0 });
  const [pending, startTransition] = useTransition();
  const listId = id + "-options";

  const updatePosition = useCallback(() => {
    const rect = inputRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(rect.width, window.innerWidth - 2 * 8);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const estimatedHeight = Math.min(256, window.innerHeight - 2 * 8);
    const top =
      rect.bottom + estimatedHeight > window.innerHeight
        ? Math.max(8, rect.top - estimatedHeight - 4)
        : rect.bottom + 4;
    setPosition({ top, left, width });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const reposition = () => updatePosition();
    const closeFromOutside = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !inputRef.current?.contains(target) &&
        !listRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("pointerdown", closeFromOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("pointerdown", closeFromOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    const search = query.trim();
    if (!open || search.length < 2) {
      return;
    }

    let cancelled = false;
    const timeout = window.setTimeout(() => {
      startTransition(async () => {
        const results = await searchLeadAssigneesAction({ query: search, leadId });
        if (!cancelled) setOptions(results);
      });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [leadId, open, query]);

  const choose = (value: string, valueName: string) => {
    setSelectedId(value);
    setSelectedName(valueName);
    setQuery("");
    setOptions([]);
    setOpen(false);
    if (submitOnSelect) {
      if (hiddenInputRef.current) hiddenInputRef.current.value = value;
      hiddenInputRef.current?.form?.requestSubmit();
    }
  };

  return (
    <>
      <input ref={hiddenInputRef} type="hidden" name={name} value={selectedId} />
      <input
        ref={inputRef}
        id={id}
        type="search"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        value={query || selectedName}
        placeholder={filter ? "Search team members" : "Search active team members"}
        onFocus={() => {
          setOpen(true);
          updatePosition();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          updatePosition();
        }}
        className={className}
      />
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={`${label} suggestions`}
            style={position}
            className="fixed z-[140] max-h-64 overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl shadow-slate-950/15"
          >
            {filter && (
              <button
                type="button"
                role="option"
                aria-selected={selectedId === ""}
                onClick={() => choose("", "")}
                className="block w-full rounded-lg px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                All owners
              </button>
            )}
            <button
              type="button"
              role="option"
              aria-selected={filter ? selectedId === "unassigned" : selectedId === ""}
              onClick={() => choose(filter ? "unassigned" : "", "Unassigned")}
              className="block w-full rounded-lg px-3 py-2 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              Unassigned
            </button>
            {pending && (
              <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
                Searching…
              </p>
            )}
            {!pending && query.trim().length >= 2 && options.length === 0 && (
              <p className="px-3 py-2 text-xs text-muted-foreground">No matching active users.</p>
            )}
            {query.trim().length >= 2 && options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={selectedId === option.id}
                onClick={() => choose(option.id, option.fullName)}
                className="block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent"
              >
                {option.fullName}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
