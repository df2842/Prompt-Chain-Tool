"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createStep, moveStep } from "@/app/(tool)/chains/actions";
import EmptyState from "@/components/charts/EmptyState";
import { OFFLINE } from "@/components/crud/useCrudAction";
import { MAX_STEPS } from "@/lib/chains";
import type { PromptChainStep } from "@/lib/domain";
import StepCard, { type MoveControl } from "./StepCard";
import StepForm, { blankStep } from "./StepForm";
import { useToast } from "./Toast";

/** Where focus goes once the server's new step list has rendered. */
type FocusTarget =
  | { kind: "move"; stepId: number; index: number; control: MoveControl }
  | { kind: "delete"; stepId: number; index: number }
  | { kind: "add"; stepId: number };

/** Fallbacks when the preferred control is disabled at its new position (e.g. Up on step 1). */
const FALLBACK: Record<MoveControl, string[]> = {
  up: ["up", "down", "heading"],
  down: ["down", "up", "heading"],
  select: ["select", "heading"],
};

function focusIn(list: HTMLElement | null, stepId: number, controls: string[]): boolean {
  const card = list?.querySelector(`[data-step-id="${stepId}"]`);
  if (!card) return false;
  for (const control of controls) {
    const el = card.querySelector<HTMLElement>(`[data-control="${control}"]`);
    if (el && !(el as HTMLButtonElement).disabled) {
      el.focus();
      if (control === "heading") el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return true;
    }
  }
  return false;
}

/**
 * The chain's steps in run order, with reorder, edit, delete and "Add step".
 * One move runs at a time. After a move, delete or add, focus lands on the
 * moved step's same button, the step that took the deleted one's place, or
 * the new step, once the refreshed list has rendered. Results go to the
 * page's toast (a live region).
 */
export default function StepList({
  chainId,
  steps,
  readOnly,
}: {
  chainId: number;
  steps: PromptChainStep[];
  readOnly: boolean;
}) {
  const toast = useToast();
  const [busy, startMove] = useTransition();
  const [movingId, setMovingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<FocusTarget | null>(null);
  const wasAdding = useRef(false);

  // Runs after every render: waits until the list shows the change, then moves focus.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    const ids = steps.map((s) => s.id);
    if (target.kind === "move") {
      if (ids[target.index] !== target.stepId) return;
      focusIn(listRef.current, target.stepId, FALLBACK[target.control]);
    } else if (target.kind === "delete") {
      if (ids.includes(target.stepId)) return;
      if (ids.length === 0) addRef.current?.focus();
      else focusIn(listRef.current, ids[Math.min(target.index, ids.length - 1)], ["heading"]);
    } else {
      if (!ids.includes(target.stepId)) return;
      focusIn(listRef.current, target.stepId, ["heading"]);
    }
    focusAfter.current = null;
  });

  // Closing the add form without adding returns focus to its button.
  useEffect(() => {
    if (adding) wasAdding.current = true;
    else if (wasAdding.current) {
      wasAdding.current = false;
      if (!focusAfter.current) addRef.current?.focus();
    }
  }, [adding]);

  function move(step: PromptChainStep, toIndex: number, control: MoveControl) {
    if (busy) return;
    setMovingId(step.id);
    startMove(async () => {
      try {
        const result = await moveStep(chainId, step.id, toIndex);
        if (result.ok) focusAfter.current = { kind: "move", stepId: step.id, index: toIndex, control };
        toast(result);
      } catch {
        toast(OFFLINE);
      }
    });
  }

  const full = steps.length >= MAX_STEPS;

  return (
    <div>
      {steps.length === 0 ? (
        <EmptyState icon="🪜" title="No steps yet">
          Start with an image step that describes the photo, then add text steps that build on it.
        </EmptyState>
      ) : (
        <ol ref={listRef} aria-label="Steps in run order">
          {steps.map((step, i) => (
            <li key={step.id}>
              {i > 0 && (
                <div aria-hidden className="flex justify-center py-0.5 text-sm leading-none text-muted">
                  ↓
                </div>
              )}
              <StepCard
                chainId={chainId}
                step={step}
                position={i + 1}
                total={steps.length}
                readOnly={readOnly}
                busy={busy}
                moving={busy && movingId === step.id}
                onMove={move}
                onDeleted={(deleted, result) => {
                  focusAfter.current = { kind: "delete", stepId: deleted.id, index: i };
                  toast(result);
                }}
                onResult={toast}
              />
            </li>
          ))}
        </ol>
      )}

      {!readOnly && (
        <div className="mt-4">
          {adding ? (
            <section aria-labelledby="add-step-title" className="card border-2 border-primary/40 p-4 sm:p-5">
              <h3 id="add-step-title" className="mb-3 text-base font-bold">
                New step {steps.length + 1}
              </h3>
              <StepForm
                initial={blankStep(steps.length === 0)}
                position={steps.length + 1}
                submitLabel="Add step"
                pendingLabel="Adding…"
                save={async (values) => {
                  const result = await createStep(chainId, values);
                  if (result.ok) focusAfter.current = { kind: "add", stepId: result.id };
                  return result;
                }}
                onSaved={(result) => {
                  toast(result);
                  setAdding(false);
                }}
                onCancel={() => setAdding(false)}
              />
            </section>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button
                ref={addRef}
                type="button"
                className="btn btn-primary"
                disabled={full}
                onClick={() => setAdding(true)}
              >
                <span aria-hidden>＋</span> Add step
              </button>
              {full && <p className="text-sm text-muted">{MAX_STEPS} steps is the limit.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
