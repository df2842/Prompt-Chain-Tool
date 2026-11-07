"use client";

import type { ReactNode } from "react";
import { charLength } from "@/lib/chains";

/** What a form control needs from its field wrapper. */
export type FieldA11y = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };

/**
 * Label + control + hint/error, with the ids wired up. `count` shows a live
 * "12 / 80" counter (red past the limit) next to the label.
 */
export function Field({
  id,
  label,
  hint,
  error,
  count,
  className = "",
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  count?: { text: string; max: number };
  className?: string;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  const used = count ? charLength(count.text) : 0;

  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        {count && (
          <span className={`text-xs tabular-nums ${used > count.max ? "font-semibold text-danger" : "text-muted"}`}>
            {used.toLocaleString("en-US")} / {count.max.toLocaleString("en-US")}
          </span>
        )}
      </div>
      {children({ id, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined })}
      {error && (
        <p id={errorId} className="mt-1 text-xs font-semibold text-danger">
          {error}
        </p>
      )}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Puts focus on the first field (in form order) that has an error. */
export function focusFirstError(form: HTMLFormElement, names: string[], errors: Partial<Record<string, string>>) {
  const first = names.find((n) => errors[n]);
  if (!first) return;
  const el = form.elements.namedItem(first);
  if (el instanceof HTMLElement) el.focus();
}

/** Red border for an invalid control (the `.input`/`.textarea` focus color stays primary). */
export const INVALID = "aria-invalid:border-danger";
