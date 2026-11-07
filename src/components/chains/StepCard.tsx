"use client";

import { useEffect, useId, useRef, useState } from "react";
import { deleteStep, updateStep } from "@/app/(tool)/chains/actions";
import DeleteButton from "@/components/crud/DeleteButton";
import type { Success } from "@/components/crud/useCrudAction";
import PromptBlock, { PromptMarks } from "@/components/pipeline/PromptBlock";
import { BADGE_TONE, IoBadge, StepLabel } from "@/components/pipeline/badges";
import { usesEarlierOutput } from "@/components/pipeline/pipeline-utils";
import type { ActionResult } from "@/lib/action";
import { stepFields } from "@/lib/chains";
import type { PromptChainStep } from "@/lib/domain";
import StepForm from "./StepForm";

export type MoveControl = "up" | "down" | "select";

/**
 * Prompts the two-line preview might clip on a phone (about 35 mono characters
 * a line at 375px). Errs toward showing the toggle.
 */
function isLong(text: string): boolean {
  return text.length > 35 || text.includes("\n");
}

/** "SYSTEM  first two lines of the prompt…" */
function Preview({ label, text, position }: { label: string; text: string; position: number }) {
  return (
    <div className="flex min-w-0 gap-2">
      <span className="w-12 shrink-0 pt-px text-[10px] font-semibold uppercase tracking-wide text-muted">{label}</span>
      <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
        <PromptMarks text={text} position={position} />
      </p>
    </div>
  );
}

/**
 * One step: its position, name, input -> output, temperature and the first
 * lines of its prompts (expand for all), with Move up/down (plus "Move to"
 * for long chains), Edit (inline form) and Delete (two-step confirm).
 * Reorder buttons stay focusable while a move is pending (aria-disabled),
 * so focus isn't dropped; the list puts it back after the new order lands.
 */
export default function StepCard({
  chainId,
  step,
  position,
  total,
  readOnly,
  busy,
  moving,
  onMove,
  onDeleted,
  onResult,
}: {
  chainId: number;
  step: PromptChainStep;
  /** 1-based place in the chain. */
  position: number;
  total: number;
  readOnly: boolean;
  /** Some step is being moved: reorder controls wait. */
  busy: boolean;
  /** This step is the one being moved. */
  moving: boolean;
  onMove: (step: PromptChainStep, toIndex: number, control: MoveControl) => void;
  onDeleted: (step: PromptChainStep, result: Success) => void;
  onResult: (result: ActionResult) => void;
}) {
  const uid = useId();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // "Move to" pick, remembered only for the position it was made at.
  const [pick, setPick] = useState<{ at: number; value: string } | null>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  useEffect(() => {
    if (editing) wasEditing.current = true;
    else if (wasEditing.current) {
      wasEditing.current = false;
      editRef.current?.focus();
    }
  }, [editing]);

  const target = pick?.at === position ? pick.value : String(position);

  const long = isLong(step.system_prompt) || isLong(step.user_prompt) || (step.purpose?.length ?? 0) > 80;
  const appendsInput =
    step.input_type === "text" && position > 1 && !usesEarlierOutput(step.system_prompt, step.user_prompt);
  const promptsId = `${uid}-prompts`;
  const reorderClass = "btn btn-secondary aria-disabled:cursor-wait aria-disabled:opacity-60";
  const move = (toIndex: number, control: MoveControl) => {
    if (!busy) onMove(step, toIndex, control);
  };

  return (
    <article
      data-step-id={step.id}
      aria-labelledby={`${uid}-title`}
      className={`card p-3 transition sm:p-4 ${moving ? "ring-2 ring-primary/60" : ""}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h3
          id={`${uid}-title`}
          tabIndex={-1}
          data-control="heading"
          className="min-w-0 max-w-full rounded-lg text-base outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <StepLabel order={position} name={step.name} />
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <IoBadge input={step.input_type} output={step.output_type} />
          <span
            className={`badge whitespace-nowrap ${BADGE_TONE.neutral}`}
            title="Temperature: low = predictable, high = varied (0 to 2)"
          >
            <span aria-hidden>🌡️</span>
            <span className="sr-only">Temperature</span>{" "}
            {Number.isFinite(step.temperature) ? step.temperature.toFixed(2) : "—"}
          </span>
        </div>
      </div>
      {step.purpose && !editing && (
        <p className={`mt-1 break-words text-sm text-muted ${expanded ? "" : "line-clamp-2"}`}>{step.purpose}</p>
      )}

      {editing ? (
        <div className="mt-3 border-t border-border pt-3">
          <StepForm
            initial={stepFields(step)}
            position={position}
            submitLabel="Save step"
            pendingLabel="Saving…"
            save={(values) => updateStep(chainId, step.id, values)}
            onSaved={(result) => {
              onResult(result);
              setEditing(false);
            }}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <>
          <div id={promptsId} className="mt-3">
            {expanded ? (
              <div className="space-y-3">
                <PromptBlock label="System prompt" text={step.system_prompt} position={position} />
                <PromptBlock
                  label="User prompt"
                  hint={step.input_type === "image" ? "(sent with the photo)" : undefined}
                  text={step.user_prompt}
                  position={position}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Preview label="System" text={step.system_prompt} position={position} />
                <Preview label="User" text={step.user_prompt} position={position} />
              </div>
            )}
          </div>
          {(long || appendsInput) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {long && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm -ml-2"
                  aria-expanded={expanded}
                  aria-controls={promptsId}
                  onClick={() => setExpanded(!expanded)}
                >
                  <span aria-hidden className={`inline-block transition ${expanded ? "rotate-90" : ""}`}>
                    ▸
                  </span>
                  {expanded ? "Hide full prompts" : "Show full prompts"}
                </button>
              )}
              {appendsInput && (
                <p className="text-xs text-muted">
                  <span aria-hidden>↪</span> Gets the previous output as “Input:”.
                </p>
              )}
            </div>
          )}

          {!readOnly && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <div role="group" aria-label={`Reorder step ${position}`} className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-control="up"
                  className={reorderClass}
                  disabled={position === 1}
                  aria-disabled={busy || undefined}
                  aria-label={`Move step ${position} up`}
                  onClick={() => move(position - 2, "up")}
                >
                  <span aria-hidden>↑</span> Up
                </button>
                <button
                  type="button"
                  data-control="down"
                  className={reorderClass}
                  disabled={position === total}
                  aria-disabled={busy || undefined}
                  aria-label={`Move step ${position} down`}
                  onClick={() => move(position, "down")}
                >
                  <span aria-hidden>↓</span> Down
                </button>
                {total > 3 && (
                  <span className="flex items-center gap-1">
                    <label htmlFor={`${uid}-to`} className="sr-only">
                      Move step {position} to position
                    </label>
                    <select
                      id={`${uid}-to`}
                      data-control="select"
                      className="input h-10 w-auto py-0 pr-8"
                      value={target}
                      onChange={(e) => setPick({ at: position, value: e.target.value })}
                    >
                      {Array.from({ length: total }, (_, i) => (
                        <option key={i} value={i + 1}>
                          Step {i + 1}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={reorderClass}
                      disabled={Number(target) === position}
                      aria-disabled={busy || undefined}
                      onClick={() => move(Number(target) - 1, "select")}
                    >
                      Move
                      <span className="sr-only">
                        {" "}
                        step {position} to position {target}
                      </span>
                    </button>
                  </span>
                )}
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <button ref={editRef} type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
                  <span aria-hidden>✏️</span> Edit<span className="sr-only"> step {position}</span>
                </button>
                <DeleteButton
                  itemName={`step ${position}, ${step.name}`}
                  confirmText={`Delete step ${position}, “${step.name}”? Later steps move up.`}
                  deleteAction={() => deleteStep(chainId, step.id)}
                  onDeleted={(result) => onDeleted(step, result)}
                />
              </div>
            </div>
          )}
        </>
      )}
    </article>
  );
}
