import type { Supabase } from "@/lib/admin";
import type { GenerationRequest, LlmResponse } from "@/lib/domain";
import { trustedImageUrl } from "@/lib/format";
import { CAPTION_ARENA_URL } from "@/lib/links";
import { isMissingSchema } from "@/lib/setup";

/**
 * Chain runs: what the Generate page sends to Caption Arena's chain-run API
 * (contract C2), the NDJSON events it streams back, and the read-only data
 * behind "Media" (/chains/[id]/media) and run details (/runs/[id]). Pure
 * except for the loaders, which take the signed-in admin's Supabase client
 * (RLS decides what comes back), so client components can import it too.
 */

/* ---- Limits (mirror contract C2) ------------------------------------------ */

export const RUN_COUNT_MIN = 1;
export const RUN_COUNT_MAX = 10;
export const RUN_COUNT_DEFAULT = 5;
/** Largest photo the chain-run API accepts. */
export const RUN_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;
// Longest caption: CAPTION_MAX (200) in the copied caption parser below.
export const MEDIA_PER_PAGE = 12;
export const PHOTOS_PER_PAGE = 12;
/** A run still "running" after this long almost certainly crashed without finishing. */
export const RUN_STALE_MS = 10 * 60_000;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Positive bigint id from a URL segment or form field (ids above 2^53 are rejected rather than rounded). */
export function parseId(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^[1-9]\d{0,15}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}

/** "3" -> 3 within 1..10; "" or missing -> the default; anything else -> null. */
export function parseCount(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return RUN_COUNT_DEFAULT;
  if (typeof raw !== "string" || !/^\d{1,2}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= RUN_COUNT_MIN && n <= RUN_COUNT_MAX ? n : null;
}

export type RunImageType = "image/jpeg" | "image/png" | "image/webp";
export const RUN_IMAGE_EXT: Record<RunImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Real file type from the first bytes (never trust the browser's label). */
export function sniffImage(b: Uint8Array): RunImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Caption Arena's page for one photo. */
export function photoHref(imageId: string): string {
  return `${CAPTION_ARENA_URL}/gallery/${imageId}`;
}

/* ---- NDJSON events from /api/run (contract C2) ---------------------------- */

export type RunEvent =
  | { type: "start"; requestId: string | null; imageId: string; imageUrl: string; steps: { order: number; name: string }[] }
  | { type: "step"; order: number; name: string; status: "running" }
  | { type: "step"; order: number; name: string; status: "done"; model: string; latencyMs: number; output: string }
  | { type: "done"; requestId: string | null; captions: string[]; saved: number; imageId: string; output: string }
  | { type: "error"; message: string; order?: number };

/** One NDJSON line -> a typed event, or null for anything malformed. */
export function parseRunEvent(line: string): RunEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const id = (v: unknown) => (typeof v === "string" && v ? v : null);
  switch (e.type) {
    case "start":
      return {
        type: "start",
        requestId: id(e.requestId),
        imageId: str(e.imageId),
        imageUrl: str(e.imageUrl),
        steps: (Array.isArray(e.steps) ? e.steps : [])
          .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
          .map((s) => ({ order: num(s.order), name: str(s.name) })),
      };
    case "step":
      return e.status === "done"
        ? {
            type: "step",
            status: "done",
            order: num(e.order),
            name: str(e.name),
            model: str(e.model),
            latencyMs: num(e.latencyMs),
            output: str(e.output),
          }
        : { type: "step", status: "running", order: num(e.order), name: str(e.name) };
    case "done":
      return {
        type: "done",
        requestId: id(e.requestId),
        captions: (Array.isArray(e.captions) ? e.captions : []).filter((c): c is string => typeof c === "string"),
        saved: num(e.saved),
        imageId: str(e.imageId),
        output: str(e.output),
      };
    case "error":
      return {
        type: "error",
        message: str(e.message) || "The run failed.",
        ...(typeof e.order === "number" ? { order: e.order } : {}),
      };
    default:
      return null;
  }
}

/* ---- Captions from a step's output ------------------------------------------
 * Verbatim copy of Caption Arena's parser (Hello-World/src/lib/chain-runner.ts,
 * CAPTION_MAX through parseCaptions), so unsaved runs list the same captions
 * the run streamed. Keep the two identical: change both or neither.
 */

/** Longest caption kept (captions.text has no SQL limit; the Admin Panel's editor allows 200). */
export const CAPTION_MAX = 200;

/** Some models wrap JSON in a ```json fence even when asked not to. */
const unfence = (text: string) =>
  text
    .trim()
    .replace(/^```[\w-]*\s*\n?([\s\S]*?)\n?\s*```$/, "$1")
    .trim();

/** JSON.parse that forgives trailing commas ("a",]); undefined if it isn't JSON. */
function readJson(source: string): { value: unknown } | undefined {
  for (const attempt of [source, source.replace(/,\s*([\]}])/g, "$1")]) {
    try {
      return { value: JSON.parse(attempt) };
    } catch {
      // Try the next form.
    }
  }
  return undefined;
}

/** Strings in a JSON list; {caption} / {text} objects count too. */
const stringsIn = (list: unknown[]): string[] =>
  list.flatMap((item) => {
    if (typeof item === "string") return [item];
    const entry = item as { caption?: unknown; text?: unknown } | null;
    const value = entry?.caption ?? entry?.text;
    return typeof value === "string" ? [value] : [];
  });

/** A JSON list, {captions: [...]}, the first list holding strings, or one {caption} / {text} object. */
function captionsInJson(value: object): string[] {
  if (Array.isArray(value)) return stringsIn(value);
  const record = value as Record<string, unknown>;
  if (Array.isArray(record.captions)) return stringsIn(record.captions);
  const list = Object.values(record).find((v): v is unknown[] => Array.isArray(v) && stringsIn(v).length > 0);
  return stringsIn(list ?? [record]);
}

/** List markers, numbering and "Caption 2:" labels at the start of a line ("24-hour" and "1.5" don't count). */
const LINE_PREFIX = /^(?:[-*•·–—]+\s+|\(?\d{1,2}[.)]\s+|#\d{1,2}[:.)]\s+|(?:caption|joke)\s*#?\d{0,2}\s*[:.)-]\s+)+/i;
/** A line that is only a label ("Caption 2:", "**Joke 3**"), with the caption on the next line. */
const LABEL_ONLY = /^(?:caption|joke)\s*#?\d{0,2}\s*[:.)-]?$/i;
/** Lines without a letter or digit ("---", "]", "},") are layout, not captions. */
const HAS_TEXT = /[\p{L}\p{N}]/u;
const unbold = (line: string) => line.replace(/\*\*(.+?)\*\*/g, "$1");

/**
 * One caption per line. When 2+ lines are numbered, bulleted or labelled,
 * only those count (so "Here are five:" and "Hope you laugh!" around a list
 * are skipped); otherwise only a leading header line ending in ':' is dropped.
 */
function captionLines(text: string): string[] {
  const lines = text
    .split("\n")
    .map((line) => unbold(line).trim())
    // Also skips ``` fences and JSON leftovers such as `"captions": [`.
    .filter((line) => HAS_TEXT.test(line) && !line.startsWith("```") && !/[[{]$/.test(line) && !LABEL_ONLY.test(line));
  const marked = lines.filter((line) => LINE_PREFIX.test(line));
  if (marked.length >= 2) return marked;
  const endsInColon = (line: string) => line.endsWith(":");
  // Meme captions end in ':' too ("Me trying to adult:"), so all-colon lines are
  // kept, unless the first is set apart by a blank line like a model's intro.
  const introGap = /^[^\n]*:[ \t*]*\r?\n[ \t]*\r?\n/.test(text.trimStart());
  const header =
    lines.length > 1 &&
    endsInColon(lines[0]) &&
    !LINE_PREFIX.test(lines[0]) &&
    (introGap || !lines.every(endsInColon));
  return header ? lines.slice(1) : lines;
}

/**
 * The captions in a step's output, in order. JSON is used wherever it is:
 * the whole answer, a ```fenced``` block, or else the outermost [...] or
 * {...} if that holds captions. Otherwise one per line (see captionLines).
 * List markers, "Caption N:" labels, **bold** and surrounding quotes are
 * stripped; captions are trimmed, de-duplicated ignoring case, 1-CAPTION_MAX
 * characters, at most `count`.
 */
export function parseCaptions(text: string | null | undefined, count: number): string[] {
  const body = unfence(text ?? "");
  const outermost = (open: string, close: string) => {
    const from = body.indexOf(open);
    return from >= 0 ? body.slice(from, body.lastIndexOf(close) + 1) : "";
  };
  // Searched in the raw text, so the first of two fenced blocks is found.
  const fenced = /```[\w-]*\s*([\s\S]*?)```/.exec(text ?? "")?.[1] ?? "";
  let candidates: string[] | undefined;
  for (const [i, source] of [body, fenced, outermost("[", "]"), outermost("{", "}")].entries()) {
    const json = source ? readJson(source) : undefined;
    if (typeof json?.value === "string") candidates = captionLines(json.value);
    else if (json?.value && typeof json.value === "object") candidates = captionsInJson(json.value);
    // A bracket slice only counts with captions in it: a joke may contain "[1]".
    if (candidates && (candidates.length > 0 || i < 2)) break;
    candidates = undefined;
  }
  candidates ??= captionLines(body);

  const seen = new Set<string>();
  const captions: string[] = [];
  for (const raw of candidates) {
    if (captions.length >= count) break;
    const caption = unbold(raw.replace(/\s+/g, " "))
      .trim()
      .replace(LINE_PREFIX, "")
      .replace(/^["“]([^"“”]*)["”],?$/, "$1")
      .trim();
    const key = caption.toLowerCase();
    if (!HAS_TEXT.test(caption) || caption.length > CAPTION_MAX || seen.has(key)) continue;
    seen.add(key);
    captions.push(caption);
  }
  return captions;
}

/* ---- End of the copied block ----------------------------------------------- */

/* ---- Labels ----------------------------------------------------------------- */

/** Week 8 adds 'chain_run' (this tool) to the kinds in domain.ts. */
export const RUN_KINDS = ["upload", "more_jokes", "describe", "chain_run"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export const RUN_STATUSES = ["succeeded", "failed", "running"] as const satisfies readonly GenerationRequest["status"][];
export type RunStatus = (typeof RUN_STATUSES)[number];

export const STATUS_LABEL: Record<RunStatus, string> = { succeeded: "Succeeded", failed: "Failed", running: "Running" };

/** "850 ms", "4.2 s", "1m 05s". */
export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 999.5) return `${Math.round(ms)} ms`;
  if (ms < 59_500) return `${(ms / 1000).toFixed(ms < 9_950 ? 1 : 0)} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

export function durationMs(start: string | null | undefined, end: string | null | undefined): number | null {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Number.isFinite(ms) ? Math.max(0, ms) : null;
}

/* ---- URL params -------------------------------------------------------------- */

export type SearchParams = Record<string, string | string[] | undefined>;

export function param(sp: SearchParams, key: string, max = 100): string {
  const v = sp[key];
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s.slice(0, max) : "";
}

export function pickEnum<T extends string>(value: string, allowed: readonly T[]): T | "" {
  return (allowed as readonly string[]).includes(value) ? (value as T) : "";
}

export function parsePage(value: string): number {
  return /^\d{1,4}$/.test(value) ? Math.max(1, Number(value)) : 1;
}

/** "/x" + only the non-empty params. */
export function hrefWith(path: string, params: Record<string, string | number | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/* ---- Loaders -------------------------------------------------------------------- */

/** Thrown when the week 7 tables are missing, so pages can show <SetupNotice />. */
export class SchemaMissingError extends Error {
  constructor() {
    super("The week 7 tables don't exist yet.");
    this.name = "SchemaMissingError";
  }
}

type DbError = { message: string; code?: string | null } | null | undefined;

function check(error: DbError): void {
  if (!error) return;
  if (isMissingSchema(error)) throw new SchemaMissingError();
  throw new Error(error.message || "The database returned an error.");
}

/** PostgREST returns a many-to-one embed as an object, but be lenient about arrays. */
function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export type RunStepInfo = { position: number; name: string; input: "image" | "text"; output: "text" | "json" };
export type RunChainInfo = { id: number; name: string; slug: string; steps: RunStepInfo[] };

/** A chain and its steps in run order (position = 1-based index). Null if it doesn't exist. */
export async function loadRunChain(supabase: Supabase, id: number): Promise<RunChainInfo | null> {
  const [chainRes, stepRes] = await Promise.all([
    supabase.from("prompt_chains").select("id, name, slug").eq("id", id).maybeSingle(),
    supabase
      .from("prompt_chain_steps")
      .select("name, input_type, output_type")
      .eq("chain_id", id)
      .order("step_order")
      .order("id"),
  ]);
  check(chainRes.error);
  check(stepRes.error);
  if (!chainRes.data) return null;
  type Step = { name: string; input_type: RunStepInfo["input"]; output_type: RunStepInfo["output"] };
  return {
    ...(chainRes.data as { id: number; name: string; slug: string }),
    steps: ((stepRes.data ?? []) as Step[]).map((s, i) => ({
      position: i + 1,
      name: s.name,
      input: s.input_type,
      output: s.output_type,
    })),
  };
}

export type PhotoChoice = { id: string; url: string; createdAt: string };
export type PhotoPage = { photos: PhotoChoice[]; page: number; hasMore: boolean };

/** Recent Caption Arena photos, newest first, for "Use an existing photo". */
export async function loadPhotoPage(supabase: Supabase, page: number): Promise<PhotoPage> {
  const from = (page - 1) * PHOTOS_PER_PAGE;
  const { data, error } = await supabase
    .from("images")
    .select("id, public_url, created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + PHOTOS_PER_PAGE); // one extra row tells us there is a next page
  check(error);
  const rows = (data ?? []) as { id: string; public_url: string; created_at: string }[];
  return {
    page,
    hasMore: rows.length > PHOTOS_PER_PAGE,
    photos: rows.slice(0, PHOTOS_PER_PAGE).map((r) => ({ id: r.id, url: trustedImageUrl(r.public_url), createdAt: r.created_at })),
  };
}

/** One photo by id (for ?image= on the Generate page), or null. */
export async function loadPhoto(supabase: Supabase, id: string): Promise<PhotoChoice | null> {
  if (!UUID.test(id)) return null;
  const { data } = await supabase.from("images").select("id, public_url, created_at").eq("id", id.toLowerCase()).maybeSingle();
  const r = data as { id: string; public_url: string; created_at: string } | null;
  return r ? { id: r.id, url: trustedImageUrl(r.public_url), createdAt: r.created_at } : null;
}

export type Person = { id: string; full_name: string | null; email: string | null; avatar_url: string | null };

/** Names and avatars for user ids. Labels only, so failures return an empty map. */
async function peopleFor(supabase: Supabase, ids: string[]): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const { data, error } = await supabase.from("profiles").select("id, full_name, email, avatar_url").in("id", unique);
  if (error || !data) return new Map();
  return new Map((data as Person[]).map((p) => [p.id, p]));
}

const REQUEST_COLUMNS = "id, user_id, chain_id, image_id, kind, style, status, error, caption_count, started_at, finished_at";

export type RunRow = Omit<GenerationRequest, "kind"> & { kind: RunKind };

/** What a run left behind: its saved captions, or captions parsed from its last step. */
export type RunOutput = {
  captions: string[];
  source: "saved" | "parsed" | null;
  /** Last successful step's text when it isn't captions (e.g. a re-describe). */
  text: string | null;
};

/** Saved captions win; otherwise a succeeded run's last ok step is parsed (a describe run keeps its text). */
function outputFor(run: RunRow, saved: string[], lastOk: string | null): RunOutput {
  if (saved.length > 0) return { captions: saved, source: "saved", text: null };
  if (run.status !== "succeeded" || !lastOk) return { captions: [], source: null, text: null };
  if (run.kind === "describe") return { captions: [], source: null, text: lastOk };
  // The requested count isn't stored, so show up to the most a run can ask for.
  const parsed = parseCaptions(lastOk, RUN_COUNT_MAX);
  return parsed.length > 0 ? { captions: parsed, source: "parsed", text: null } : { captions: [], source: null, text: lastOk };
}

export type MediaFilters = { kind: RunKind | ""; status: RunStatus | ""; page: number };

export function parseMediaFilters(sp: SearchParams): MediaFilters {
  return {
    kind: pickEnum(param(sp, "kind", 12), RUN_KINDS),
    status: pickEnum(param(sp, "status", 12), RUN_STATUSES),
    page: parsePage(param(sp, "page", 6)),
  };
}

export type MediaItem = RunRow & { imageUrl: string | null; user: Person | null; output: RunOutput };
export type ChainMedia = { items: MediaItem[]; total: number; page: number; totalPages: number };

/** Runs of one chain (every kind), newest first, one page at a time. */
export async function loadChainMedia(supabase: Supabase, chainId: number, f: MediaFilters): Promise<ChainMedia> {
  const filtered = (columns: string, head = false) => {
    let q = supabase.from("generation_requests").select(columns, head ? { count: "exact", head: true } : undefined);
    q = q.eq("chain_id", chainId);
    if (f.kind) q = q.eq("kind", f.kind);
    if (f.status) q = q.eq("status", f.status);
    return q;
  };

  const countRes = await filtered("id", true);
  check(countRes.error);
  const total = countRes.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / MEDIA_PER_PAGE));
  const page = Math.min(f.page, totalPages);
  if (total === 0) return { items: [], total, page, totalPages };

  type Row = RunRow & { images: { public_url: string } | { public_url: string }[] | null };
  const from = (page - 1) * MEDIA_PER_PAGE;
  const listRes = await filtered(`${REQUEST_COLUMNS}, images(public_url)`)
    .order("started_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + MEDIA_PER_PAGE - 1);
  check(listRes.error);
  const rows = (listRes.data ?? []) as unknown as Row[];
  const ids = rows.map((r) => r.id);

  // Saved captions, linked by captions.request_id.
  const savedRes = await supabase
    .from("captions")
    .select("request_id, text")
    .in("request_id", ids)
    .order("created_at")
    .order("id")
    .limit(1000);
  const saved = new Map<string, string[]>();
  for (const c of (savedRes.error ? [] : (savedRes.data ?? [])) as { request_id: string; text: string }[]) {
    saved.set(c.request_id, [...(saved.get(c.request_id) ?? []), c.text]);
  }

  // Runs with nothing saved: the last ok step's answer (highest step first).
  const needOutput = rows.filter((r) => r.status === "succeeded" && !saved.has(r.id)).map((r) => r.id);
  const lastOk = new Map<string, string>();
  if (needOutput.length > 0) {
    const { data } = await supabase
      .from("llm_responses")
      .select("request_id, response_text")
      .in("request_id", needOutput)
      .eq("status", "ok")
      .order("step_order", { ascending: false })
      .order("attempt", { ascending: false })
      .limit(300);
    for (const r of (data ?? []) as { request_id: string; response_text: string | null }[]) {
      if (!lastOk.has(r.request_id) && r.response_text) lastOk.set(r.request_id, r.response_text);
    }
  }

  const people = await peopleFor(
    supabase,
    rows.map((r) => r.user_id),
  );

  return {
    total,
    page,
    totalPages,
    items: rows.map(({ images, ...r }) => {
      const img = one(images);
      return {
        ...r,
        imageUrl: img ? trustedImageUrl(img.public_url) : null,
        user: people.get(r.user_id) ?? null,
        output: outputFor(r, saved.get(r.id) ?? [], lastOk.get(r.id) ?? null),
      };
    }),
  };
}

const RESPONSE_COLUMNS =
  "id, request_id, step_order, step_name, model_id, api_model_id, attempt, status, latency_ms, input_tokens, output_tokens, prompt, response_text, error, created_at";

export type RunStepCalls = { position: number; name: string; calls: LlmResponse[]; ok: boolean };

export type RunDetail = {
  run: RunRow;
  imageUrl: string | null;
  chain: { id: number; name: string } | null;
  user: Person | null;
  steps: RunStepCalls[];
  callCount: number;
  output: RunOutput;
};

/** One run with every model call grouped by step. Null if it doesn't exist (or RLS hides it). */
export async function loadRun(supabase: Supabase, id: string): Promise<RunDetail | null> {
  type Row = RunRow & {
    images: { public_url: string } | { public_url: string }[] | null;
    prompt_chains: { id: number; name: string } | { id: number; name: string }[] | null;
  };
  const [runRes, callRes, savedRes] = await Promise.all([
    supabase
      .from("generation_requests")
      .select(`${REQUEST_COLUMNS}, images(public_url), prompt_chains(id, name)`)
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("llm_responses")
      .select(RESPONSE_COLUMNS)
      .eq("request_id", id)
      .order("step_order")
      .order("attempt")
      .order("created_at")
      .order("id"),
    supabase.from("captions").select("text").eq("request_id", id).order("created_at").order("id"),
  ]);
  check(runRes.error);
  check(callRes.error);
  if (!runRes.data) return null;
  const { images, prompt_chains, ...run } = runRes.data as unknown as Row;
  const calls = (callRes.data ?? []) as LlmResponse[];

  const byStep = new Map<number, LlmResponse[]>();
  for (const c of calls) byStep.set(c.step_order, [...(byStep.get(c.step_order) ?? []), c]);
  const steps = [...byStep.entries()]
    .sort(([a], [b]) => a - b)
    .map(([position, list]) => ({
      position,
      name: list[list.length - 1].step_name,
      calls: list,
      ok: list.some((c) => c.status === "ok"),
    }));
  const lastOk = [...calls].reverse().find((c) => c.status === "ok" && c.response_text)?.response_text ?? null;
  const saved = savedRes.error ? [] : ((savedRes.data ?? []) as { text: string }[]).map((c) => c.text);
  const people = await peopleFor(supabase, [run.user_id]);
  const img = one(images);

  return {
    run,
    imageUrl: img ? trustedImageUrl(img.public_url) : null,
    chain: one(prompt_chains),
    user: people.get(run.user_id) ?? null,
    steps,
    callCount: calls.length,
    output: outputFor(run, saved, lastOk),
  };
}
