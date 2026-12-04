"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

function getUsernameError(value: string) {
  const username = value.trim();
  if (username.length < 3) return "Username must be at least 3 characters.";
  if (username.length > 100) return "Username must be 100 characters or fewer.";
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    return "Use letters, numbers, periods, underscores, or hyphens. Example: rahul.sharma.";
  }
  return null;
}

export function UsernameField({ serverError }: { serverError?: string }) {
  const [value, setValue] = useState("");
  const [hasChanged, setHasChanged] = useState(false);
  const validationError = value ? getUsernameError(value) : null;
  const error = hasChanged ? validationError : serverError ?? validationError;
  const valid = value.length > 0 && validationError === null;

  useEffect(() => {
    if (!serverError) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("error");
    url.searchParams.delete("field");
    window.history.replaceState(window.history.state, "", url);
  }, [serverError]);

  return (
    <div>
      <label htmlFor="create-user-username" className="block text-xs font-medium">
        Username
      </label>
      <input
        id="create-user-username"
        required
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        minLength={3}
        maxLength={100}
        pattern="[a-zA-Z0-9._-]+"
        title="Use letters, numbers, periods, underscores, or hyphens. Example: rahul.sharma."
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "create-user-username-error" : "create-user-username-help"}
        onChange={(event) => {
          setValue(event.currentTarget.value);
          setHasChanged(true);
        }}
        className={`field-control mt-1.5 h-11 w-full rounded-xl border bg-background px-3.5 text-sm outline-none transition focus:ring-4 focus:ring-primary/10 ${
          error
            ? "border-destructive focus:border-destructive focus:ring-destructive/10"
            : valid
              ? "border-emerald-500/60 focus:border-emerald-500"
              : "border-border focus:border-primary"
        }`}
        placeholder="e.g. rahul.sharma"
      />
      {error ? (
        <p
          id="create-user-username-error"
          role="alert"
          className="mt-1.5 text-[0.6875rem] leading-4 text-destructive"
        >
          {error}
        </p>
      ) : valid ? (
        <p className="mt-1.5 flex items-center gap-1 text-[0.625rem] text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3 w-3" />
          Username looks good. Use it or the work email to sign in.
        </p>
      ) : (
        <p
          id="create-user-username-help"
          className="mt-1.5 text-[0.625rem] leading-4 text-muted-foreground"
        >
          Example: <span className="font-medium text-foreground">rahul.sharma</span>. Use letters, numbers, dots, underscores, or hyphens.
        </p>
      )}
    </div>
  );
}
