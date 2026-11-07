"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ResultLine } from "@/components/media/useAction";
import { useCrudAction, type Success } from "@/components/crud/useCrudAction";
import type { ActionResult } from "@/lib/action";
import { CHAIN_LIMITS, checkChain, slugify, type ChainFields } from "@/lib/chains";
import { Field, focusFirstError, INVALID } from "./fields";

const ORDER = ["name", "slug", "description", "is_active"];

/**
 * Chain details form. "create" and "copy" fill the slug from the name until
 * the slug is edited by hand; "copy" (Duplicate) only asks for a name and
 * slug. Errors show once a field is left, or on submit (which focuses the
 * first bad field). Focus starts on the name field.
 */
export default function ChainForm({
  mode,
  initial,
  slugLocked = false,
  captionArena = false,
  submitLabel,
  pendingLabel,
  save,
  onSaved,
  onCancel,
}: {
  mode: "create" | "edit" | "copy";
  initial: ChainFields;
  /** Caption Arena finds its chain by slug, so that slug can't change. */
  slugLocked?: boolean;
  captionArena?: boolean;
  submitLabel: string;
  pendingLabel: string;
  save: (values: ChainFields) => Promise<ActionResult>;
  onSaved: (result: Success) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [values, setValues] = useState<ChainFields>(initial);
  const [slugEdited, setSlugEdited] = useState(mode === "edit");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const { pending, result, run, clear } = useCrudAction();
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const checked = checkChain(mode === "copy" ? { ...values, description: "", is_active: true } : values);
  const errors: Partial<Record<string, string>> = checked.ok ? {} : checked.errors;
  const shown = (name: string) => (showAll || touched[name] ? errors[name] : undefined);

  function set(patch: Partial<ChainFields>) {
    setValues((v) => ({ ...v, ...patch }));
    if (result) clear();
  }
  const touch = (name: string) => setTouched((t) => (t[name] ? t : { ...t, [name]: true }));

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    if (!checked.ok) {
      setShowAll(true);
      focusFirstError(e.currentTarget, ORDER, errors);
      return;
    }
    run(() => save(values), onSaved);
  }

  return (
    <form noValidate onSubmit={onSubmit} aria-busy={pending} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${uid}-name`} label="Name" error={shown("name")}>
          {(a11y) => (
            <input
              {...a11y}
              ref={nameRef}
              name="name"
              className={`input ${INVALID}`}
              value={values.name}
              maxLength={CHAIN_LIMITS.name}
              autoComplete="off"
              placeholder="Describe, then roast"
              onChange={(e) => {
                const name = e.target.value;
                set(slugEdited ? { name } : { name, slug: slugify(name) });
              }}
              onBlur={() => touch("name")}
            />
          )}
        </Field>
        <Field
          id={`${uid}-slug`}
          label="Slug"
          error={shown("slug")}
          hint={
            slugLocked
              ? "Locked: Caption Arena finds this chain by its slug."
              : "Lowercase letters, numbers and dashes."
          }
        >
          {(a11y) => (
            <input
              {...a11y}
              name="slug"
              className={`input font-mono read-only:bg-background read-only:text-muted ${INVALID}`}
              value={values.slug}
              readOnly={slugLocked}
              maxLength={CHAIN_LIMITS.slug}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setSlugEdited(true);
                set({ slug: e.target.value.toLowerCase().replace(/[\s_]+/g, "-") });
              }}
              onBlur={() => touch("slug")}
            />
          )}
        </Field>
        {mode !== "copy" && (
          <>
            <Field
              id={`${uid}-description`}
              label="Description"
              className="sm:col-span-2"
              error={shown("description")}
              count={{ text: values.description, max: CHAIN_LIMITS.description }}
            >
              {(a11y) => (
                <textarea
                  {...a11y}
                  name="description"
                  rows={2}
                  className={`textarea resize-y font-sans text-sm ${INVALID}`}
                  value={values.description}
                  placeholder="Optional. What this chain does, in a sentence."
                  onChange={(e) => set({ description: e.target.value })}
                  onBlur={() => touch("description")}
                />
              )}
            </Field>
            <div className="sm:col-span-2">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  name="is_active"
                  className="h-5 w-5 accent-primary"
                  checked={values.is_active}
                  onChange={(e) => set({ is_active: e.target.checked })}
                />
                Active
              </label>
              {captionArena && <p className="mt-1 text-xs text-muted">Off: Caption Arena uses its built-in prompts.</p>}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          aria-disabled={pending}
          className="btn btn-primary aria-disabled:cursor-wait aria-disabled:opacity-60"
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            if (!pending) onCancel();
          }}
        >
          Cancel
        </button>
      </div>
      <ResultLine result={result && !result.ok ? result : null} />
    </form>
  );
}
