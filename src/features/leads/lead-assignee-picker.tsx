"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { searchLeadAssigneesAction } from "./actions";

type AssigneeOption = { id: string; fullName: string; username: string };
type AssigneeCursor = { id: string; fullName: string };
type AssigneePage = { users: AssigneeOption[]; nextCursor: AssigneeCursor | null };

export function LeadAssigneePicker({
  id,
  name,
  initialId = "",
  initialName = "",
  leadId,
  filter = false,
  submitOnSelect = false,
  autoFocus = false,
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
  autoFocus?: boolean;
  label: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const loadingMoreRef = useRef(false);
  const queryRef = useRef("");
  const [selectedId, setSelectedId] = useState(initialId);
  const [selectedName, setSelectedName] = useState(initialName);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<AssigneeOption[]>([]);
  const [nextCursor, setNextCursor] = useState<AssigneeCursor | null>(null);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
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
    if (!open || (search.length > 0 && search.length < 2)) {
      return;
    }

    let cancelled = false;
    const timeout = window.setTimeout(() => {
      startTransition(async () => {
        const results = await searchLeadAssigneesAction({ query: search, leadId }) as AssigneePage;
        if (!cancelled) {
          setOptions(results.users);
          setNextCursor(results.nextCursor);
          setLoadedQuery(search);
        }
      });
    }, search.length === 0 ? 0 : 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [leadId, open, query]);

  const loadMore = () => {
    if (!nextCursor || pending || loadingMoreRef.current || loadedQuery !== query.trim()) return;
    loadingMoreRef.current = true;
    const requestQuery = query.trim();
    startTransition(async () => {
      try {
        const results = await searchLeadAssigneesAction({
          query: requestQuery,
          leadId,
          after: nextCursor,
        }) as AssigneePage;
        if (queryRef.current !== requestQuery) return;
        setOptions((current) => [...current, ...results.users]);
        setNextCursor(results.nextCursor);
      } finally {
        loadingMoreRef.current = false;
      }
    });
  };

  const choose = (value: string, valueName: string) => {
    setSelectedId(value);
    setSelectedName(valueName);
    setQuery("");
    queryRef.current = "";
    setOptions([]);
    setNextCursor(null);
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
        autoFocus={autoFocus}
        autoComplete="off"
        value={query || selectedName}
        placeholder={filter ? "Search team members" : "Search active team members"}
        onFocus={() => {
          setOpen(true);
          updatePosition();
        }}
        onChange={(event) => {
          queryRef.current = event.target.value.trim();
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
            onScroll={(event) => {
              const element = event.currentTarget;
              if (element.scrollHeight - element.scrollTop - element.clientHeight < 64) loadMore();
            }}
            className="fixed z-[140] max-h-64 overflow-y-auto rounded-xl border border-white/60 bg-gradient-to-br from-white/95 via-popover/95 to-primary/[0.06] p-1.5 text-popover-foreground shadow-xl shadow-primary/15 ring-1 ring-primary/10 backdrop-blur-2xl dark:border-white/10 dark:from-slate-950/95 dark:via-popover/95 dark:to-primary/[0.12]"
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
            {query.trim().length === 1 && (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                Type 2 or more characters to search names or usernames.
              </p>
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
                {options.length ? "Loading more team members…" : "Loading team members…"}
              </p>
            )}
            {!pending && loadedQuery === query.trim() && query.trim().length >= 2 && options.length === 0 && (
              <p className="px-3 py-2 text-xs text-muted-foreground">No matching active users.</p>
            )}
            {loadedQuery === query.trim() && options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={selectedId === option.id}
                onClick={() => choose(option.id, option.fullName.trim() || option.username)}
                className="block w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-primary/10 hover:shadow-inner hover:ring-1 hover:ring-white/50"
              >
                <span className="block whitespace-normal break-words text-sm font-semibold leading-5 text-foreground">
                  {option.fullName.trim() || option.username}
                </span>
                <span className="mt-0.5 block text-[0.6875rem] text-muted-foreground">@{option.username}</span>
              </button>
            ))}
            {loadedQuery === query.trim() && nextCursor && (
              <p className="px-3 py-2 text-center text-[0.6875rem] text-muted-foreground">
                Scroll for more · {options.length} shown
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
