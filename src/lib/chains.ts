import type { Supabase } from "@/lib/admin";
import type { PromptChain, PromptChainStep } from "@/lib/domain";
import { trustedImageUrl } from "@/lib/format";
import { CAPTION_ARENA_CHAIN_SLUG } from "@/lib/links";
import { isMissingSchema } from "@/lib/setup";

/**
 * Prompt chain rules and data for the chain list and the step editor.
 * The validators are pure (type-only imports), so client forms and the server
 * actions in src/app/(tool)/chains/actions.ts share one set of rules. The
 * limits mirror supabase/week8-chain-tool.sql.
 */

/* ---- Rules ----------------------------------------------------------------- */

export const CHAIN_LIMITS = {
  name: 80,
  description: 500,
  slug: 60,
  stepName: 80,
  purpose: 300,
  prompt: 8000,
} as const;

/** The app (not the database) caps a chain at 12 steps. */
export const MAX_STEPS = 12;

export const TEMPERATURE = { min: 0, max: 2, step: 0.05, initial: 0.7 } as const;

/** Same as the prompt_chains.slug check in week7-domain.sql. */
export const CHAIN_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,59}$/;
export const SLUG_RULE = "2 to 60 characters: lowercase letters, numbers and dashes, not starting with a dash.";

export const INPUT_TYPES = ["image", "text"] as const;
export const OUTPUT_TYPES = ["text", "json"] as const;

/** Shown when a write fails because the week 8 policies or functions aren't there yet. */
export const SETUP_MESSAGE = "Run supabase/week8-chain-tool.sql in the Supabase SQL Editor first.";

/** Caption Arena runs this chain for every upload, so it can't be deleted or re-slugged here. */
export function isCaptionArenaChain(chain: { slug: string }): boolean {
  return chain.slug === CAPTION_ARENA_CHAIN_SLUG;
}

/** Characters the way Postgres char_length() counts them (code points, not UTF-16 units). */
export function charLength(text: string): number {
  return Array.from(text).length;
}

/** Trims, normalizes line breaks and drops NUL (Postgres text can't hold it). */
function clean(value: unknown): string {
  return typeof value === "string"
    ? value
        .replace(/\u0000/g, "")
        .replace(/\r\n?/g, "\n")
        .trim()
    : "";
}

function oneLine(value: unknown): string {
  return clean(value).replace(/\s+/g, " ");
}

/** "My Chain: v2!" -> "my-chain-v2". May be shorter than 2 characters; the slug check catches that. */
export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, CHAIN_LIMITS.slug)
    .replace(/-+$/, "");
}

/** Positive bigint id from a URL segment (ids above 2^53 are rejected rather than rounded). */
export function parseId(raw: string): number | null {
  if (!/^[1-9]\d{0,15}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

export function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** What the chain form holds (and what the server action receives). */
export type ChainFields = { name: string; slug: string; description: string; is_active: boolean };
export type ChainInput = { name: string; slug: string; description: string | null; is_active: boolean };

/** What the step form holds; temperature stays text while typing. */
export type StepFields = {
  name: string;
  purpose: string;
  input_type: string;
  output_type: string;
  system_prompt: string;
  user_prompt: string;
  temperature: string;
};
export type StepInput = Pick<
  PromptChainStep,
  "name" | "purpose" | "input_type" | "output_type" | "system_prompt" | "user_prompt" | "temperature"
>;

export type FieldErrors<K extends string> = Partial<Record<K, string>>;
export type Checked<T, K extends string> = { ok: true; value: T } | { ok: false; errors: FieldErrors<K> };

function field(raw: unknown, name: string): unknown {
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>)[name] : undefined;
}

function lengthError(label: string, text: string, max: number, required: boolean): string | undefined {
  const n = charLength(text);
  if (required && n === 0) return `${label} is required.`;
  if (n > max)
    return `${label} is ${n.toLocaleString("en-US")} characters; the limit is ${max.toLocaleString("en-US")}.`;
  return undefined;
}

export function checkSlug(value: unknown): { slug: string; error?: string } {
  const slug = typeof value === "string" ? value.trim() : "";
  if (!slug) return { slug, error: "Slug is required." };
  return CHAIN_SLUG_PATTERN.test(slug) ? { slug } : { slug, error: `Slug: ${SLUG_RULE}` };
}

/** Validates a chain's details. `raw` is untrusted (it comes from a form or a server action call). */
export function checkChain(raw: unknown): Checked<ChainInput, keyof ChainFields> {
  const name = oneLine(field(raw, "name"));
  const description = clean(field(raw, "description"));
  const { slug, error: slugError } = checkSlug(field(raw, "slug"));
  const active = field(raw, "is_active");

  const errors: FieldErrors<keyof ChainFields> = {};
  const nameError = lengthError("Name", name, CHAIN_LIMITS.name, true);
  if (nameError) errors.name = nameError;
  if (slugError) errors.slug = slugError;
  const descriptionError = lengthError("Description", description, CHAIN_LIMITS.description, false);
  if (descriptionError) errors.description = descriptionError;
  if (typeof active !== "boolean") errors.is_active = "Choose whether the chain is active.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, slug, description: description || null, is_active: active === true } };
}

/** Parses a temperature typed as text or sent as a number; null unless 0-2. Rounded to numeric(3,2). */
export function parseTemperature(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\s*(\d+\.?\d*|\.\d+)\s*$/.test(value)
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n) || n < TEMPERATURE.min || n > TEMPERATURE.max) return null;
  return Math.round(n * 100) / 100;
}

/** Validates one step. `raw` is untrusted. */
export function checkStep(raw: unknown): Checked<StepInput, keyof StepFields> {
  const name = oneLine(field(raw, "name"));
  const purpose = clean(field(raw, "purpose"));
  const inputType = field(raw, "input_type");
  const outputType = field(raw, "output_type");
  const system = clean(field(raw, "system_prompt"));
  const user = clean(field(raw, "user_prompt"));
  const temperature = parseTemperature(field(raw, "temperature"));

  const errors: FieldErrors<keyof StepFields> = {};
  const nameError = lengthError("Name", name, CHAIN_LIMITS.stepName, true);
  if (nameError) errors.name = nameError;
  const purposeError = lengthError("Purpose", purpose, CHAIN_LIMITS.purpose, false);
  if (purposeError) errors.purpose = purposeError;
  if (!INPUT_TYPES.includes(inputType as never)) errors.input_type = "Input must be Image or Text.";
  if (!OUTPUT_TYPES.includes(outputType as never)) errors.output_type = "Output must be Text or JSON.";
  const systemError = lengthError("System prompt", system, CHAIN_LIMITS.prompt, true);
  if (systemError) errors.system_prompt = systemError;
  const userError = lengthError("User prompt", user, CHAIN_LIMITS.prompt, true);
  if (userError) errors.user_prompt = userError;
  if (temperature === null)
    errors.temperature = `Temperature must be a number from ${TEMPERATURE.min} to ${TEMPERATURE.max}.`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      purpose: purpose || null,
      input_type: inputType as StepInput["input_type"],
      output_type: outputType as StepInput["output_type"],
      system_prompt: system,
      user_prompt: user,
      temperature: temperature as number,
    },
  };
}

/** Form values for editing an existing step. */
export function stepFields(step: StepInput): StepFields {
  return {
    name: step.name,
    purpose: step.purpose ?? "",
    input_type: step.input_type,
    output_type: step.output_type,
    system_prompt: step.system_prompt,
    user_prompt: step.user_prompt,
    temperature: Number(step.temperature).toFixed(2),
  };
}

/* ---- Data ------------------------------------------------------------------ */

/** Thrown when the week 7 tables don't exist, so pages can show <SetupNotice />. */
export class SchemaMissingError extends Error {
  constructor() {
    super("The prompt chain tables don't exist yet.");
    this.name = "SchemaMissingError";
  }
}

type DbError = { message: string; code?: string | null } | null | undefined;

function check(error: DbError): void {
  if (!error) return;
  if (isMissingSchema(error)) throw new SchemaMissingError();
  throw new Error(error.message || "The database returned an error.");
}

const CHAIN_COLUMNS = "id, slug, name, description, is_active, created_at, updated_at";
const STEP_COLUMNS =
  "id, chain_id, step_order, name, purpose, input_type, output_type, system_prompt, user_prompt, temperature, created_at, updated_at";

type ChainRuns = { runs: number | null; lastRunAt: string | null };

/** How often a chain has run (every generation_requests row that names it). Errors become nulls. */
async function chainRuns(supabase: Supabase, chainId: number): Promise<ChainRuns> {
  const [countRes, lastRes] = await Promise.all([
    supabase.from("generation_requests").select("id", { count: "exact", head: true }).eq("chain_id", chainId),
    supabase
      .from("generation_requests")
      .select("started_at")
      .eq("chain_id", chainId)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return {
    runs: countRes.error ? null : (countRes.count ?? 0),
    lastRunAt: lastRes.error ? null : ((lastRes.data as { started_at: string } | null)?.started_at ?? null),
  };
}

/** Newest photos a chain ran on (for the list's thumbnails). */
export type ChainThumb = { requestId: string; url: string };

export const LIST_THUMBS = 4;

/** The newest distinct photos a chain generated captions for. Decoration only, so errors become []. */
async function chainThumbs(supabase: Supabase, chainId: number): Promise<ChainThumb[]> {
  type Row = { id: string; image_id: string | null; images: { public_url: string } | { public_url: string }[] | null };
  const { data, error } = await supabase
    .from("generation_requests")
    .select("id, image_id, images(public_url)")
    .eq("chain_id", chainId)
    .not("image_id", "is", null)
    .order("started_at", { ascending: false })
    .limit(24);
  if (error || !data) return [];
  const seen = new Set<string>();
  const out: ChainThumb[] = [];
  for (const row of data as unknown as Row[]) {
    const img = Array.isArray(row.images) ? row.images[0] : row.images;
    const url = img ? trustedImageUrl(img.public_url) : "";
    if (!url || !row.image_id || seen.has(row.image_id)) continue;
    seen.add(row.image_id);
    out.push({ requestId: row.id, url });
    if (out.length === LIST_THUMBS) break;
  }
  return out;
}

export type ChainSummary = PromptChain & ChainRuns & { steps: number; thumbs: ChainThumb[] };

/** Every chain (active first, then by name) with its step count and run stats. */
export async function loadChainList(supabase: Supabase): Promise<ChainSummary[]> {
  type Row = PromptChain & { prompt_chain_steps: { id: number }[] | null };
  const { data, error } = await supabase
    .from("prompt_chains")
    .select(`${CHAIN_COLUMNS}, prompt_chain_steps(id)`)
    .order("is_active", { ascending: false })
    .order("name")
    .order("id");
  check(error);
  const chains = (data ?? []) as Row[];
  const [runs, thumbs] = await Promise.all([
    Promise.all(chains.map((c) => chainRuns(supabase, c.id))),
    Promise.all(chains.map((c) => chainThumbs(supabase, c.id))),
  ]);
  return chains.map(({ prompt_chain_steps, ...chain }, i) => ({
    ...chain,
    ...runs[i],
    thumbs: thumbs[i],
    steps: prompt_chain_steps?.length ?? 0,
  }));
}

export type ChainDetail = ChainRuns & {
  chain: PromptChain;
  steps: PromptChainStep[];
  /** Humor flavors with weight > 0; without any, {{style}} is empty. */
  weightedFlavors: number;
};

/** One chain with its steps in order. Null if it doesn't exist. */
export async function loadChainDetail(supabase: Supabase, id: number): Promise<ChainDetail | null> {
  const [chainRes, stepsRes, mixRes, runs] = await Promise.all([
    supabase.from("prompt_chains").select(CHAIN_COLUMNS).eq("id", id).maybeSingle(),
    supabase.from("prompt_chain_steps").select(STEP_COLUMNS).eq("chain_id", id).order("step_order").order("id"),
    supabase.from("prompt_chain_mix").select("weight").eq("chain_id", id).gt("weight", 0),
    chainRuns(supabase, id),
  ]);
  check(chainRes.error);
  check(stepsRes.error);
  if (!chainRes.data) return null;
  return {
    chain: chainRes.data as PromptChain,
    // numeric(3,2) arrives as a JSON number, but coerce in case a driver sends a string.
    steps: ((stepsRes.data ?? []) as PromptChainStep[]).map((s) => ({ ...s, temperature: Number(s.temperature) })),
    weightedFlavors: mixRes.error ? 0 : (mixRes.data?.length ?? 0),
    ...runs,
  };
}

/**
 * Whether supabase/week8-chain-tool.sql has been run, probed with a no-op
 * reorder (chain 0, no steps). Only "function not found" counts as missing;
 * any other answer means the function exists.
 */
export async function chainToolReady(supabase: Supabase): Promise<boolean> {
  const { error } = await supabase.rpc("reorder_prompt_chain_steps", { p_chain_id: 0, p_step_ids: [] });
  return !(error && (error.code === "PGRST202" || error.code === "42883"));
}
