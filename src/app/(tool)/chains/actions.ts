"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import type { ActionResult } from "@/lib/action";
import { checkAdmin, type Supabase } from "@/lib/admin";
import {
  checkChain,
  checkStep,
  isCaptionArenaChain,
  isId,
  MAX_STEPS,
  SETUP_MESSAGE,
  type FieldErrors,
} from "@/lib/chains";
import { isMissingSchema } from "@/lib/setup";

/**
 * Prompt chain and step writes. Every action checks for a superadmin first
 * and re-validates every field (the forms are only a convenience); RLS and
 * the week 8 functions enforce the same rule inside the database. Before
 * supabase/week8-chain-tool.sql runs, writes fail with 42501 (no policy) or
 * PGRST202 (no function), or touch 0 rows, and all of those become
 * SETUP_MESSAGE.
 */

/** Like ActionResult, plus the id of what was created (the client navigates or focuses it). */
export type CreatedResult = { ok: true; message: string; id: number } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

type DbError = { code?: string | null; message: string };

/** RLS refused (no week 8 policy yet), or a week 8 function is missing. */
const SETUP_CODES = new Set(["42501", "PGRST202", "42883"]);

const GONE_CHAIN = "That prompt chain no longer exists. Go back to the list.";
const GONE_STEP = "That step no longer exists. Reload the page.";
const CHANGED = "The steps changed in another tab. Reload and try again.";

function friendly(error: DbError): string {
  if (error.code && SETUP_CODES.has(error.code)) return SETUP_MESSAGE;
  if (isMissingSchema(error)) return "The prompt chain tables don't exist yet. Run supabase/week7-domain.sql first.";
  switch (error.code) {
    case "23505":
      return "That slug is already taken. Pick another one.";
    case "23514":
      return "A field is empty, too long or out of range.";
    case "23503":
      return GONE_CHAIN;
    case "22023":
      // The week 8 functions raise it for an unknown chain or a stale step list.
      return /not found/i.test(error.message) ? GONE_CHAIN : CHANGED;
    default:
      return error.message || "The database refused the change.";
  }
}

function firstError(errors: FieldErrors<string>): string {
  return Object.values(errors).find(Boolean) ?? "Check the form and try again.";
}

/** Chain pages read the session's cookies, so they always render fresh; this refreshes the client router cache. */
function refresh(chainId?: number) {
  revalidatePath("/");
  if (chainId) {
    revalidatePath(`/chains/${chainId}`);
    revalidatePath(`/chains/${chainId}/run`);
    revalidatePath(`/chains/${chainId}/media`);
  }
}

type ChainRow = { id: number; slug: string; name: string };

async function findChain(supabase: Supabase, id: number): Promise<{ chain: ChainRow | null; error?: string }> {
  const { data, error } = await supabase.from("prompt_chains").select("id, slug, name").eq("id", id).maybeSingle();
  if (error) return { chain: null, error: friendly(error) };
  return { chain: (data as ChainRow | null) ?? null };
}

type StepRow = { id: number; name: string; step_order: number };

/** The chain's steps in run order. */
async function stepsOf(supabase: Supabase, chainId: number): Promise<{ steps: StepRow[]; error?: string }> {
  const { data, error } = await supabase
    .from("prompt_chain_steps")
    .select("id, name, step_order")
    .eq("chain_id", chainId)
    .order("step_order")
    .order("id");
  if (error) return { steps: [], error: friendly(error) };
  return { steps: ((data ?? []) as StepRow[]).map((s) => ({ ...s, id: Number(s.id) })) };
}

/** Sets step_order = 1..N in this id order, atomically (the RPC handles unique(chain_id, step_order)). */
async function reorder(supabase: Supabase, chainId: number, ids: number[]): Promise<string | null> {
  const { error } = await supabase.rpc("reorder_prompt_chain_steps", { p_chain_id: chainId, p_step_ids: ids });
  return error ? friendly(error) : null;
}

/* ---- Chains ---------------------------------------------------------------- */

export async function createChain(values: unknown): Promise<CreatedResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  const checked = checkChain(values);
  if (!checked.ok) return fail(firstError(checked.errors));

  const { data, error } = await auth.ctx.supabase.from("prompt_chains").insert(checked.value).select("id").single();
  if (error) return fail(friendly(error));
  const id = Number((data as { id: number }).id);

  refresh(id);
  return { ok: true, message: `Created “${checked.value.name}”.`, id };
}

export async function updateChain(chainId: unknown, values: unknown): Promise<ActionResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId)) return fail("Unknown prompt chain.");
  const checked = checkChain(values);
  if (!checked.ok) return fail(firstError(checked.errors));

  const { supabase } = auth.ctx;
  const { chain, error: findError } = await findChain(supabase, chainId);
  if (findError) return fail(findError);
  if (!chain) return fail(GONE_CHAIN);
  if (isCaptionArenaChain(chain) && checked.value.slug !== chain.slug) {
    return fail("Caption Arena finds this chain by its slug, so the slug can't change.");
  }

  const { data, error } = await supabase.from("prompt_chains").update(checked.value).eq("id", chainId).select("id");
  if (error) return fail(friendly(error));
  if (!data?.length) {
    // Reads are open to admins, so tell "gone" apart from "RLS has no update policy yet".
    const again = await findChain(supabase, chainId);
    return fail(again.error ?? (again.chain ? SETUP_MESSAGE : GONE_CHAIN));
  }

  refresh(chainId);
  return { ok: true, message: "Saved the chain details." };
}

/** Deletes the chain (steps and mix cascade), then goes to the list. Only failures return. */
export async function deleteChain(chainId: unknown): Promise<ActionResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId)) return fail("Unknown prompt chain.");

  const { supabase } = auth.ctx;
  const { chain, error: findError } = await findChain(supabase, chainId);
  if (findError) return fail(findError);
  if (chain) {
    if (isCaptionArenaChain(chain)) return fail("Caption Arena runs this chain, so it can't be deleted here.");
    const { data, error } = await supabase.from("prompt_chains").delete().eq("id", chainId).select("id");
    if (error) return fail(friendly(error));
    if (!data?.length) {
      // Still there after deleting 0 rows: RLS has no delete policy yet.
      const again = await findChain(supabase, chainId);
      if (again.error) return fail(again.error);
      if (again.chain) return fail(SETUP_MESSAGE);
    }
  }

  // Deleted now or already gone. Redirecting here makes the action's response
  // render "/" instead of this chain's page, which would now be "not found".
  refresh(chainId);
  // Replace, so Back doesn't return to the deleted chain's page.
  redirect("/", RedirectType.replace);
}

/** Copies the chain, its steps, humor mix and own examples (one transaction, in the RPC). */
export async function duplicateChain(chainId: unknown, values: unknown): Promise<CreatedResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId)) return fail("Unknown prompt chain.");
  const raw = values && typeof values === "object" ? (values as Record<string, unknown>) : {};
  // Same name and slug rules as a new chain (the description is copied; the copy is always active).
  const checked = checkChain({ name: raw.name, slug: raw.slug, description: "", is_active: true });
  if (!checked.ok) return fail(firstError(checked.errors));

  const { data, error } = await auth.ctx.supabase.rpc("duplicate_prompt_chain", {
    p_chain_id: chainId,
    p_name: checked.value.name,
    p_slug: checked.value.slug,
  });
  // Its 22023 name/slug messages are written for people; "not found" becomes GONE_CHAIN in friendly().
  if (error) {
    const own = error.code === "22023" && error.message && !/not found/i.test(error.message);
    return fail(own ? error.message : friendly(error));
  }
  const id = Number(data);
  if (!isId(id)) return fail(GONE_CHAIN);

  refresh(id);
  return { ok: true, message: `Created “${checked.value.name}”.`, id };
}

/* ---- Steps ----------------------------------------------------------------- */

/** Appends a step at the end of the chain. */
export async function createStep(chainId: unknown, values: unknown): Promise<CreatedResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId)) return fail("Unknown prompt chain.");
  const checked = checkStep(values);
  if (!checked.ok) return fail(firstError(checked.errors));

  const { supabase } = auth.ctx;
  const { chain, error: findError } = await findChain(supabase, chainId);
  if (findError) return fail(findError);
  if (!chain) return fail(GONE_CHAIN);

  // Two tries: another tab may take the same step_order between the read and the insert.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { steps, error: stepsError } = await stepsOf(supabase, chainId);
    if (stepsError) return fail(stepsError);
    if (steps.length >= MAX_STEPS) return fail(`A chain can have at most ${MAX_STEPS} steps.`);
    const nextOrder = steps.reduce((max, s) => Math.max(max, s.step_order), 0) + 1;

    const { data, error } = await supabase
      .from("prompt_chain_steps")
      .insert({ ...checked.value, chain_id: chainId, step_order: nextOrder })
      .select("id")
      .single();
    // 23505 here is unique (chain_id, step_order), not a slug.
    if (error?.code === "23505") {
      if (attempt === 0) continue;
      return fail(CHANGED);
    }
    if (error) return fail(friendly(error));

    refresh(chainId);
    return { ok: true, message: `Added step ${steps.length + 1}.`, id: Number((data as { id: number }).id) };
  }
  return fail(CHANGED);
}

export async function updateStep(chainId: unknown, stepId: unknown, values: unknown): Promise<ActionResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId) || !isId(stepId)) return fail("Unknown step.");
  const checked = checkStep(values);
  if (!checked.ok) return fail(firstError(checked.errors));

  const { supabase } = auth.ctx;
  const { data, error } = await supabase
    .from("prompt_chain_steps")
    .update(checked.value)
    .eq("id", stepId)
    .eq("chain_id", chainId)
    .select("id");
  if (error) return fail(friendly(error));
  if (!data?.length) {
    // Reads are open to admins, so tell "gone" apart from "RLS has no update policy yet".
    const { data: exists } = await supabase
      .from("prompt_chain_steps")
      .select("id")
      .eq("id", stepId)
      .eq("chain_id", chainId)
      .maybeSingle();
    return fail(exists ? SETUP_MESSAGE : GONE_STEP);
  }

  refresh(chainId);
  return { ok: true, message: `Saved “${checked.value.name}”.` };
}

/** Deletes a step, then renumbers the rest 1..N so positions stay compact. */
export async function deleteStep(chainId: unknown, stepId: unknown): Promise<ActionResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId) || !isId(stepId)) return fail("Unknown step.");

  const { supabase } = auth.ctx;
  const { data, error } = await supabase
    .from("prompt_chain_steps")
    .delete()
    .eq("id", stepId)
    .eq("chain_id", chainId)
    .select("id, name");
  if (error) return fail(friendly(error));
  if (!data?.length) {
    const { data: exists } = await supabase
      .from("prompt_chain_steps")
      .select("id")
      .eq("id", stepId)
      .eq("chain_id", chainId)
      .maybeSingle();
    if (exists) return fail(SETUP_MESSAGE);
    refresh(chainId);
    return { ok: true, message: "That step was already deleted." };
  }
  const name = (data[0] as { name: string }).name;

  // Gaps don't change the run order (steps sort by step_order), so a failed renumber isn't an error.
  const { steps } = await stepsOf(supabase, chainId);
  if (steps.some((s, i) => s.step_order !== i + 1)) {
    const renumberError = await reorder(
      supabase,
      chainId,
      steps.map((s) => s.id),
    );
    if (renumberError) console.error("[deleteStep] renumber failed:", renumberError);
  }

  refresh(chainId);
  return { ok: true, message: `Deleted “${name}”.` };
}

/** Moves a step to `toIndex` (0-based) and renumbers the chain in one RPC call. */
export async function moveStep(chainId: unknown, stepId: unknown, toIndex: unknown): Promise<ActionResult> {
  const auth = await checkAdmin();
  if (!auth.ok) return fail(auth.error);
  if (!isId(chainId) || !isId(stepId)) return fail("Unknown step.");
  if (typeof toIndex !== "number" || !Number.isSafeInteger(toIndex) || toIndex < 0) return fail("Unknown position.");

  const { supabase } = auth.ctx;
  const { steps, error: stepsError } = await stepsOf(supabase, chainId);
  if (stepsError) return fail(stepsError);
  const from = steps.findIndex((s) => s.id === stepId);
  if (from === -1) return fail(GONE_STEP);
  if (toIndex >= steps.length) return fail(`Pick a position from 1 to ${steps.length}.`);
  const moved = steps[from];
  if (from === toIndex) return { ok: true, message: `“${moved.name}” is already step ${toIndex + 1}.` };

  const ids = steps.map((s) => s.id);
  ids.splice(from, 1);
  ids.splice(toIndex, 0, stepId);
  const reorderError = await reorder(supabase, chainId, ids);
  if (reorderError) return fail(reorderError);

  refresh(chainId);
  return { ok: true, message: `Moved “${moved.name}” to step ${toIndex + 1}.` };
}
