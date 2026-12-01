"use client";

import { useState } from "react";
import { Check, Eye, EyeOff, KeyRound } from "lucide-react";

const passwordRequirements = [
  { label: "At least 8 characters", test: (value: string) => value.length >= 8 },
  {
    label: "Uppercase and lowercase letters",
    test: (value: string) => /[A-Z]/.test(value) && /[a-z]/.test(value),
  },
  { label: "At least one number", test: (value: string) => /[0-9]/.test(value) },
  { label: "At least one symbol", test: (value: string) => /[^A-Za-z0-9]/.test(value) },
];

export function PasswordField({
  id,
  name,
  label,
  placeholder,
  autoComplete = "new-password",
  showGuidance = false,
}: {
  id: string;
  name: string;
  label: string;
  placeholder: string;
  autoComplete?: string;
  showGuidance?: boolean;
}) {
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const completedRequirements = passwordRequirements.filter(({ test }) => test(password)).length;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          minLength={8}
          maxLength={128}
          onChange={(event) => setPassword(event.currentTarget.value)}
          className="field-control h-11 w-full px-3.5 pr-11 text-sm outline-none"
          placeholder={placeholder}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute right-2 top-1.5 grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {showGuidance && (
        <div className="mt-3 rounded-xl border border-border/80 bg-muted/25 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-xs font-semibold">
              <KeyRound className="h-3.5 w-3.5 text-primary" />
              Password checklist
            </p>
            <span className="text-[11px] font-medium text-muted-foreground" aria-live="polite">
              {completedRequirements === passwordRequirements.length
                ? "All requirements met"
                : password.length > 0
                  ? `${completedRequirements} of ${passwordRequirements.length} complete`
                  : "Make it memorable and unique"}
            </span>
          </div>
          <div
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Password requirements completed"
            aria-valuemin={0}
            aria-valuemax={passwordRequirements.length}
            aria-valuenow={completedRequirements}
          >
            <div
              className={`h-full rounded-full transition-all ${
                completedRequirements === passwordRequirements.length
                  ? "bg-emerald-500"
                  : "bg-primary"
              }`}
              style={{ width: `${(completedRequirements / passwordRequirements.length) * 100}%` }}
            />
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {passwordRequirements.map(({ label: requirement, test }) => {
              const complete = test(password);
              return (
                <li
                  key={requirement}
                  className={`flex items-center gap-2 text-xs ${
                    complete ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"
                  }`}
                >
                  <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                    complete ? "bg-emerald-500/10" : "bg-muted"
                  }`}>
                    {complete ? <Check className="h-3 w-3" /> : null}
                  </span>
                  {requirement}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 border-t border-border/70 pt-3 text-[11px] leading-5 text-muted-foreground">
            Tip: start with a phrase you can remember, then add a capital letter, a number, and a symbol. Avoid reusing passwords.
          </p>
        </div>
      )}
    </div>
  );
}
