"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { jpegName, pickError, shrinkImage } from "@/components/media/upload";
import { Expandable } from "@/components/pipeline/PromptBlock";
import { IoBadge } from "@/components/pipeline/badges";
import { trustedImageUrl } from "@/lib/format";
import { prettyModel } from "@/lib/joke-styles";
import {
  formatMs,
  parseRunEvent,
  photoHref,
  RUN_COUNT_DEFAULT,
  RUN_COUNT_MAX,
  RUN_UPLOAD_MAX_BYTES,
  type PhotoChoice,
  type PhotoPage,
  type RunEvent,
  type RunStepInfo,
} from "@/lib/runs";
import PhotoPicker from "./PhotoPicker";
import { CaptionList } from "./ui";

type Mode = "upload" | "existing";
type Phase = "idle" | "running" | "done" | "error";
type StepStatus = "waiting" | "running" | "done" | "failed";
type LiveStep = Partial<RunStepInfo> & {
  position: number;
  name: string;
  status: StepStatus;
  model?: string;
  latencyMs?: number;
  /** What the step returned. */
  text?: string;
};
type Result = { captions: string[]; saved: number; imageId: string; output: string; saveRequested: boolean };

const COUNTS = Array.from({ length: RUN_COUNT_MAX }, (_, i) => i + 1);

/** Fallback when /api/run answers with an error but no JSON message. */
function statusMessage(status: number): string {
  if (status === 401) return "Your session expired. Sign in again.";
  if (status === 403) return "Superadmins only.";
  if (status === 404) return "Caption Arena's chain-run API wasn't found. Is it deployed?";
  if (status === 413) return "The photo is too large.";
  if (status === 415) return "Use a JPEG, PNG or WebP image.";
  if (status === 502) return "Couldn't reach Caption Arena. Try again in a moment.";
  if (status === 504) return "Caption Arena timed out. Try again.";
  return `The run failed (error ${status}).`;
}

/** Splits the NDJSON response into events as they arrive. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<RunEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) {
      const event = line.trim() ? parseRunEvent(line) : null;
      if (event) yield event;
    }
    if (done) return;
  }
}

/**
 * Generate page: pick a photo (new upload or an existing Caption Arena
 * photo), run the chain through /api/run, and show each step live from the
 * NDJSON stream, then the captions.
 */
export default function RunChain({
  chainId,
  steps,
  photos,
  preset,
}: {
  chainId: number;
  steps: RunStepInfo[];
  /** First page of recent photos, or null if they couldn't be loaded. */
  photos: PhotoPage | null;
  /** Photo picked via ?image=<id>. */
  preset: PhotoChoice | null;
}) {
  const [mode, setMode] = useState<Mode>(preset ? "existing" : "upload");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photo, setPhoto] = useState<PhotoChoice | null>(preset);
  const [saveExisting, setSaveExisting] = useState(false);
  const [count, setCount] = useState(RUN_COUNT_DEFAULT);
  const [phase, setPhase] = useState<Phase>("idle");
  const [live, setLive] = useState<LiveStep[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickProblem, setPickProblem] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLElement | null>(null);
  /** Where Caption Arena stores the photo (from the start event). */
  const photoUrlRef = useRef("");
  const running = phase === "running";

  // Free the old preview URL whenever it changes, and on unmount.
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  // Seconds counter while the chain runs.
  useEffect(() => {
    if (!running) return;
    const started = performance.now();
    const id = setInterval(() => setElapsed(Math.floor((performance.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [running]);

  // Ask before leaving mid-run (the run would be lost).
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  // Stop streaming if the page goes away.
  useEffect(() => {
    const aborts = abortRef;
    return () => aborts.current?.abort();
  }, []);

  const pick = (f: File | undefined | null) => {
    if (!f || running) return;
    const problem = pickError(f);
    setPickProblem(problem);
    if (problem) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const imageSteps = steps.filter((s) => s.input === "image").map((s) => s.position);
  const ready = steps.length > 0 && (mode === "upload" ? !!file : !!photo);

  const update = (position: number, patch: Partial<LiveStep>) =>
    setLive((list) => list.map((s) => (s.position === position ? { ...s, ...patch } : s)));

  const handle = (event: RunEvent) => {
    if (event.type === "start") {
      setRequestId(event.requestId);
      photoUrlRef.current = event.imageUrl;
      if (event.steps.length > 0) {
        setLive(
          event.steps.map((s) => {
            const local = steps.find((l) => l.position === s.order && l.name === s.name);
            return { ...local, position: s.order, name: s.name, status: "waiting" };
          }),
        );
      }
    } else if (event.type === "step") {
      if (event.status === "running") update(event.order, { status: "running" });
      else update(event.order, { status: "done", model: event.model, latencyMs: event.latencyMs, text: event.output });
    } else if (event.type === "done") {
      setRequestId((id) => event.requestId ?? id);
      setResult({
        captions: event.captions,
        saved: event.saved,
        imageId: event.imageId,
        output: event.output,
        saveRequested: mode === "upload" || saveExisting,
      });
      setPhase("done");
      // The upload is in Caption Arena now: pick it, so running again doesn't upload a copy.
      if (mode === "upload" && event.imageId) {
        setPhoto({ id: event.imageId, url: trustedImageUrl(photoUrlRef.current), createdAt: new Date().toISOString() });
        setMode("existing");
        setFile(null);
        setPreview(null);
      }
    } else {
      setLive((list) =>
        list.map((s) =>
          (event.order ? s.position === event.order : s.status === "running") ? { ...s, status: "failed" } : s,
        ),
      );
      setError(event.message);
      setPhase("error");
    }
  };

  const run = async () => {
    if (!ready || running) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setResult(null);
    setRequestId(null);
    photoUrlRef.current = "";
    setElapsed(0);
    setLive(steps.map((s) => ({ ...s, status: "waiting" })));
    setPhase("running");
    if (window.matchMedia("(max-width: 1023px)").matches) {
      resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    try {
      const form = new FormData();
      form.set("chain_id", String(chainId));
      form.set("count", String(count));
      if (mode === "upload") {
        if (!file) throw new Error("Pick a photo first.");
        const blob = await shrinkImage(file);
        if (blob.size > RUN_UPLOAD_MAX_BYTES) throw new Error("Even after shrinking, this photo is over 4 MB.");
        form.set("file", blob, jpegName(file));
        form.set("save_captions", "1");
      } else {
        if (!photo) throw new Error("Pick a photo first.");
        form.set("image_id", photo.id);
        form.set("save_captions", saveExisting ? "1" : "0");
      }

      const res = await fetch("/api/run", { method: "POST", body: form, signal: controller.signal });
      if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
        throw new Error(typeof data?.error === "string" && data.error ? data.error : statusMessage(res.status));
      }

      let finished = false;
      for await (const event of readEvents(res.body)) {
        handle(event);
        if (event.type === "done" || event.type === "error") finished = true;
      }
      if (!finished) throw new Error("The run stopped before it finished. Try again.");
    } catch (err) {
      if (controller.signal.aborted) return;
      const message =
        err instanceof TypeError ? "Network error. Check your connection and try again." : err instanceof Error ? err.message : "";
      handle({ type: "error", message: message || "Something went wrong. Try again." });
    }
  };

  const shown: LiveStep[] = live.length > 0 ? live : steps.map((s) => ({ ...s, status: "waiting" }));
  const current = shown.find((s) => s.status === "running");
  const liveMessage = running
    ? current
      ? `Step ${current.position} of ${shown.length}: ${current.name}`
      : "Starting the run"
    : phase === "done" && result
      ? `Done. ${result.captions.length} captions.`
      : "";

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-6">
      {/* Left: photo + options + Run */}
      <section className="card min-w-0 space-y-4 p-4 sm:p-5" aria-labelledby="run-input">
        <h2 id="run-input" className="sr-only">
          Input
        </h2>
        <fieldset disabled={running} className="grid grid-cols-2 gap-2">
          <legend className="mb-2 text-sm font-semibold">Photo</legend>
          <ModeOption checked={mode === "upload"} onSelect={() => setMode("upload")} icon="📤" title="Upload a new photo" />
          <ModeOption checked={mode === "existing"} onSelect={() => setMode("existing")} icon="🖼️" title="Use an existing photo" />
        </fieldset>

        {mode === "upload" ? (
          <div className="space-y-2">
            <label
              className={`relative grid min-h-44 cursor-pointer place-items-center overflow-hidden rounded-2xl border-2 border-dashed border-border bg-background transition focus-within:border-primary hover:border-primary/60 ${
                running ? "pointer-events-none opacity-80" : ""
              }`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pick(e.dataTransfer.files?.[0]);
              }}
            >
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                disabled={running}
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = ""; // allow re-picking the same file
                }}
              />
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt="Selected photo" className="max-h-64 w-full object-contain" />
              ) : (
                <span className="p-6 text-center">
                  <span aria-hidden className="block text-4xl">
                    📷
                  </span>
                  <span className="mt-2 block font-semibold">Choose or drop a photo</span>
                  <span className="block text-xs text-muted">Saved to Caption Arena with its captions</span>
                </span>
              )}
            </label>
            {file && <p className="truncate text-xs text-muted">{file.name} · click the photo to change it</p>}
            {pickProblem && (
              <p role="alert" className="text-sm font-semibold text-danger">
                {pickProblem}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* A photo picked by a finished upload run still shows if the list failed to load. */}
            {(photos || photo) && (
              <PhotoPicker
                initial={photos ?? { photos: [], page: 1, hasMore: false }}
                selected={photo}
                onSelect={setPhoto}
                disabled={running}
              />
            )}
            {!photos && (
              <p role="alert" className="text-sm text-danger">
                Couldn&apos;t load photos. Reload to try again.
              </p>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={saveExisting}
                disabled={running}
                onChange={(e) => setSaveExisting(e.target.checked)}
              />
              Also add the captions to this photo
            </label>
          </div>
        )}

        {steps.length > 0 && (imageSteps.length === 0 || steps[0].input !== "image") && (
          <p className="rounded-xl bg-background px-3 py-2 text-xs text-muted">
            <span aria-hidden>ℹ️ </span>
            {imageSteps.length === 0
              ? "No image step: the model never sees the photo."
              : `The photo only goes to image steps (${imageSteps.join(", ")}).`}
          </p>
        )}

        <div className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
          <label className="text-sm font-semibold">
            Captions
            <select
              className="input mt-1 w-24"
              value={count}
              disabled={running}
              onChange={(e) => setCount(Number(e.target.value))}
            >
              {COUNTS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-primary btn-lg min-w-0 flex-1" disabled={!ready || running} onClick={run}>
            {running ? (
              <>
                <Spinner /> Running… {elapsed}s
              </>
            ) : (
              <>Run chain ▶</>
            )}
          </button>
        </div>
        {!ready && !running && (
          <p className="text-xs text-muted">
            {steps.length === 0 ? (
              <>
                This chain has no steps.{" "}
                <Link href={`/chains/${chainId}`} className="font-semibold text-primary hover:underline">
                  Add one
                </Link>
              </>
            ) : (
              "Pick a photo first."
            )}
          </p>
        )}
      </section>

      {/* Right: live steps + result */}
      <section ref={resultsRef} className="card min-w-0 scroll-mt-20 space-y-4 p-4 sm:p-5" aria-labelledby="run-steps">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="run-steps" className="text-lg font-bold">
            {phase === "idle" ? "Steps" : "Last run"}
          </h2>
          {phase !== "idle" && <span className="text-xs tabular-nums text-muted">{elapsed}s</span>}
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {liveMessage}
        </p>

        {shown.length === 0 ? (
          <p className="text-sm text-muted">No steps yet.</p>
        ) : (
          <ol className="space-y-2">
            {shown.map((s) => (
              <li
                key={s.position}
                className={`rounded-xl border p-3 ${s.status === "failed" ? "border-danger/50" : s.status === "running" ? "border-primary" : "border-border"}`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <StepBubble position={s.position} status={s.status} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                  {s.input && s.output && <IoBadge input={s.input} output={s.output} />}
                  {s.status === "done" && (
                    <span className="w-full text-xs tabular-nums text-muted sm:w-auto">
                      {prettyModel(s.model)} · {formatMs(s.latencyMs)}
                    </span>
                  )}
                  {s.status === "failed" && <span className="text-xs font-semibold text-danger">Failed</span>}
                </div>
                {s.status === "done" && s.text !== undefined && (
                  <div className="mt-2">
                    <Expandable label="Output" text={s.text} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-danger/50 bg-danger/10 p-3">
            <p className="font-semibold text-danger">
              <span aria-hidden>⚠️</span> {error}
            </p>
            <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={run} disabled={!ready || running}>
              ↻ Try again
            </button>
          </div>
        )}

        {phase === "done" && result && (
          <div className="space-y-3 border-t border-border pt-4">
            <h3 className="font-bold">
              {result.captions.length > 0 ? `${result.captions.length} captions` : "No captions found"}
            </h3>
            {result.captions.length > 0 ? (
              <CaptionList captions={result.captions} />
            ) : (
              <Expandable label="Final output" text={result.output} open />
            )}
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <SaveStatus result={result} />
              {requestId ? (
                <Link href={`/runs/${requestId}`} className="btn btn-ghost btn-sm">
                  Run details →
                </Link>
              ) : (
                <span className="text-xs text-muted">Not logged: run supabase/week8-chain-tool.sql to keep history.</span>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** Caption Arena skips repeats and stops at 16 jokes per photo, so `saved` can be below the caption count. */
function SaveStatus({ result }: { result: Result }) {
  const { saved, imageId } = result;
  const total = result.captions.length;
  if (!result.saveRequested) return <span className="text-xs text-muted">Not saved (preview only)</span>;
  if (saved === 0) return <span className="text-xs text-muted">Nothing new to save</span>;
  const label = saved >= total ? "Saved to Caption Arena" : `Saved ${saved} of ${total} (repeats or the photo is full)`;
  if (!imageId) return <span className="text-xs text-muted">{label}</span>;
  return (
    <a href={photoHref(imageId)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
      {label} ↗
    </a>
  );
}

function ModeOption({ checked, onSelect, icon, title }: { checked: boolean; onSelect: () => void; icon: string; title: string }) {
  return (
    <label
      className={`flex cursor-pointer flex-col items-center gap-1 rounded-2xl border-2 p-3 text-center text-sm font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${
        checked ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card hover:border-primary/60"
      }`}
    >
      <input type="radio" name="run-photo-mode" className="sr-only" checked={checked} onChange={onSelect} />
      <span aria-hidden className="text-2xl">
        {icon}
      </span>
      {title}
    </label>
  );
}

function Spinner() {
  return (
    <span
      aria-hidden
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
    />
  );
}

function StepBubble({ position, status }: { position: number; status: StepStatus }) {
  const base = "grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold";
  if (status === "running") {
    return (
      <span className={`${base} bg-primary text-primary-foreground`} title="Running">
        <Spinner />
        <span className="sr-only">Step {position}, running</span>
      </span>
    );
  }
  if (status === "done") {
    return (
      <span className={`${base} bg-success text-white dark:text-black`} title="Done">
        <span aria-hidden>✓</span>
        <span className="sr-only">Step {position}, done</span>
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className={`${base} bg-danger text-white dark:text-black`} title="Failed">
        <span aria-hidden>✕</span>
        <span className="sr-only">Step {position}, failed</span>
      </span>
    );
  }
  return <span className={`${base} bg-border text-foreground`}>{position}</span>;
}
