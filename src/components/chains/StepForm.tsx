"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ResultLine } from "@/components/media/useAction";
import { useCrudAction, type Success } from "@/components/crud/useCrudAction";
import { PLACEHOLDER_TIP, PLACEHOLDER_TONE } from "@/components/pipeline/PromptBlock";
import { isKnownPlaceholder, placeholdersIn, usesEarlierOutput } from "@/components/pipeline/pipeline-utils";
import type { ActionResult } from "@/lib/action";
import { CHAIN_LIMITS, checkStep, parseTemperature, TEMPERATURE, type StepFields } from "@/lib/chains";
import { Field, focusFirstError, INVALID } from "./fields";

const ORDER = ["name", "purpose", "input_type", "output_type", "temperature", "system_prompt", "user_prompt"];

/** Blank form for a new step; the first step usually reads the photo. */
export function blankStep(first: boolean): StepFields {
  return {
    name: "",
    purpose: "",
    input_type: first ? "image" : "text",
    output_type: "text",
    system_prompt: "",
    user_prompt: "",
    temperature: TEMPERATURE.initial.toFixed(2),
  };
}

/**
 * Create/edit form for one step. `position` is where the step sits (or will
 * sit) in the chain, so {{stepN}} of a later step is flagged as unknown.
 * Errors show once a field is left, or on submit (which focuses the first
 * bad field). Focus starts on the name field.
 */
export default function StepForm({
  initial,
  position,
  submitLabel,
  pendingLabel,
  save,
  onSaved,
  onCancel,
}: {
  initial: StepFields;
  position: number;
  submitLabel: string;
  pendingLabel: string;
  save: (values: StepFields) => Promise<ActionResult>;
  onSaved: (result: Success) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [values, setValues] = useState<StepFields>(initial);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const { pending, result, run, clear } = useCrudAction();
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const checked = checkStep(values);
  const errors: Partial<Record<string, string>> = checked.ok ? {} : checked.errors;
  const shown = (name: string) => (showAll || touched[name] ? errors[name] : undefined);
  const unknown = placeholdersIn(values.system_prompt, values.user_prompt).filter(
    (name) => !isKnownPlaceholder(name, values.input_type, position),
  );
  const appendsInput =
    values.input_type === "text" && position > 1 && !usesEarlierOutput(values.system_prompt, values.user_prompt);
  const slider = parseTemperature(values.temperature) ?? TEMPERATURE.initial;

  function set(patch: Partial<StepFields>) {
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
        <Field id={`${uid}-name`} label="Step name" error={shown("name")}>
          {(a11y) => (
            <input
              {...a11y}
              ref={nameRef}
              name="name"
              className={`input ${INVALID}`}
              value={values.name}
              maxLength={CHAIN_LIMITS.stepName}
              autoComplete="off"
              placeholder="Describe the photo"
              onChange={(e) => set({ name: e.target.value })}
              onBlur={() => touch("name")}
            />
          )}
        </Field>
        <Field id={`${uid}-purpose`} label="Purpose" error={shown("purpose")}>
          {(a11y) => (
            <input
              {...a11y}
              name="purpose"
              className={`input ${INVALID}`}
              value={values.purpose}
              maxLength={CHAIN_LIMITS.purpose}
              autoComplete="off"
              placeholder="Optional note for admins"
              onChange={(e) => set({ purpose: e.target.value })}
              onBlur={() => touch("purpose")}
            />
          )}
        </Field>

        <div className="grid grid-cols-2 gap-4 sm:col-span-2 sm:grid-cols-[1fr_1fr_2fr]">
          <Field id={`${uid}-input`} label="Input" error={shown("input_type")}>
            {(a11y) => (
              <select
                {...a11y}
                name="input_type"
                className={`input ${INVALID}`}
                value={values.input_type}
                onChange={(e) => set({ input_type: e.target.value })}
              >
                <option value="image">🖼️ Image</option>
                <option value="text">📝 Text</option>
              </select>
            )}
          </Field>
          <Field id={`${uid}-output`} label="Output" error={shown("output_type")}>
            {(a11y) => (
              <select
                {...a11y}
                name="output_type"
                className={`input ${INVALID}`}
                value={values.output_type}
                onChange={(e) => set({ output_type: e.target.value })}
              >
                <option value="text">📝 Text</option>
                <option value="json">{"{ } JSON"}</option>
              </select>
            )}
          </Field>
          <Field
            id={`${uid}-temperature`}
            label="Temperature"
            className="col-span-2 sm:col-span-1"
            error={shown("temperature")}
            hint="Low = predictable, high = varied."
          >
            {(a11y) => (
              <div className="flex items-center gap-3">
                <input
                  {...a11y}
                  name="temperature"
                  type="number"
                  inputMode="decimal"
                  min={TEMPERATURE.min}
                  max={TEMPERATURE.max}
                  step={TEMPERATURE.step}
                  className={`input w-24 shrink-0 tabular-nums ${INVALID}`}
                  value={values.temperature}
                  onChange={(e) => set({ temperature: e.target.value })}
                  onBlur={() => touch("temperature")}
                />
                <input
                  type="range"
                  aria-label="Temperature slider"
                  tabIndex={-1}
                  min={TEMPERATURE.min}
                  max={TEMPERATURE.max}
                  step={TEMPERATURE.step}
                  className="min-w-0 flex-1 accent-primary"
                  value={slider}
                  onChange={(e) => set({ temperature: Number(e.target.value).toFixed(2) })}
                />
              </div>
            )}
          </Field>
        </div>

        <Field
          id={`${uid}-system`}
          label="System prompt"
          className="sm:col-span-2"
          error={shown("system_prompt")}
          count={{ text: values.system_prompt, max: CHAIN_LIMITS.prompt }}
        >
          {(a11y) => (
            <textarea
              {...a11y}
              name="system_prompt"
              rows={5}
              className={`textarea field-sizing-content max-h-[45vh] min-h-28 resize-y ${INVALID}`}
              value={values.system_prompt}
              placeholder="You are a comedy writer…"
              onChange={(e) => set({ system_prompt: e.target.value })}
              onBlur={() => touch("system_prompt")}
            />
          )}
        </Field>
        <Field
          id={`${uid}-user`}
          label="User prompt"
          className="sm:col-span-2"
          error={shown("user_prompt")}
          count={{ text: values.user_prompt, max: CHAIN_LIMITS.prompt }}
          hint={
            values.input_type === "image"
              ? "Sent along with the photo."
              : appendsInput
                ? "No {{input}} here, so the previous output is added as “Input:”."
                : undefined
          }
        >
          {(a11y) => (
            <textarea
              {...a11y}
              name="user_prompt"
              rows={3}
              className={`textarea field-sizing-content max-h-[35vh] min-h-20 resize-y ${INVALID}`}
              value={values.user_prompt}
              placeholder={position > 1 ? "Write {{count}} captions about:\n{{input}}" : "Describe this image."}
              onChange={(e) => set({ user_prompt: e.target.value })}
              onBlur={() => touch("user_prompt")}
            />
          )}
        </Field>
      </div>

      {unknown.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span aria-hidden>⚠️</span> Will be empty:
          {unknown.map((name) => (
            <code
              key={name}
              className={`min-w-0 max-w-full break-all rounded px-1.5 py-0.5 font-mono ${PLACEHOLDER_TONE.unknown}`}
              title={PLACEHOLDER_TIP.unknown}
            >
              {`{{${name}}}`}
            </code>
          ))}
        </p>
      )}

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
