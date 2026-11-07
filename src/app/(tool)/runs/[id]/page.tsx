import Link from "next/link";
import { notFound } from "next/navigation";
import SetupNotice from "@/components/SetupNotice";
import { Expandable } from "@/components/pipeline/PromptBlock";
import { AttemptBadge, CallStatusBadge, KindBadge, RequestStatusBadge, StepLabel } from "@/components/pipeline/badges";
import { CaptionList, UserChip } from "@/components/runs/ui";
import { requireAdmin } from "@/lib/admin";
import type { LlmResponse } from "@/lib/domain";
import { formatDateTime, timeAgo } from "@/lib/format";
import { prettyModel } from "@/lib/joke-styles";
import {
  durationMs,
  formatMs,
  loadRun,
  photoHref,
  RUN_STALE_MS,
  SchemaMissingError,
  UUID,
  type RunDetail,
} from "@/lib/runs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Run" };

/** Request time, read once per render so every "x ago" agrees. */
function requestTime(): number {
  return Date.now();
}

function tokens(c: LlmResponse): string {
  if (c.input_tokens === null && c.output_tokens === null) return "—";
  const n = (v: number | null) => (v === null ? "?" : v.toLocaleString("en-US"));
  return `${n(c.input_tokens)} in · ${n(c.output_tokens)} out`;
}

/** One run: photo, facts, captions, and every model call step by step. */
export default async function RunDetailPage({ params }: PageProps<"/runs/[id]">) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  let detail: RunDetail | null = null;
  try {
    detail = await loadRun(supabase, id.toLowerCase());
  } catch (err) {
    if (!(err instanceof SchemaMissingError)) throw err;
    return <SetupNotice what="The generation request tables" />;
  }
  if (!detail) notFound();

  const { run, imageUrl, chain, user, steps, callCount, output } = detail;
  const now = requestTime();
  const stale = run.status === "running" && now - new Date(run.started_at).getTime() > RUN_STALE_MS;

  return (
    <div>
      <Link href={chain ? `/chains/${chain.id}/media` : "/"} className="btn btn-ghost btn-sm -ml-3 mb-1">
        ← {chain ? `${chain.name} media` : "All chains"}
      </Link>
      <header className="mb-4 sm:mb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Run</h1>
          <RequestStatusBadge status={run.status} stale={stale} />
          <KindBadge kind={run.kind} />
        </div>
        <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm text-muted">
          <time dateTime={run.started_at} title={formatDateTime(run.started_at)}>
            {timeAgo(run.started_at, now)}
          </time>
          <span aria-hidden>·</span>
          <UserChip user={user} userId={run.user_id} />
        </p>
      </header>

      {run.error && (
        <div role="note" className="card mb-4 border-danger/50 p-4">
          <p className="font-semibold text-danger">
            <span aria-hidden>⚠️</span> Error
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words font-mono text-sm">{run.error}</p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-6">
        {/* Left: photo, facts, captions */}
        <div className="min-w-0 space-y-4">
          <div className="card overflow-hidden">
            {imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt="Photo this run used" className="max-h-72 w-full bg-border/40 object-contain" />
            ) : (
              <p className="grid h-32 place-items-center text-sm text-muted">
                <span>
                  <span aria-hidden>🖼️ </span>No photo (it may have been deleted)
                </span>
              </p>
            )}
            {run.image_id && (
              <div className="flex flex-wrap gap-2 border-t border-border p-3">
                <a href={photoHref(run.image_id)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                  Caption Arena ↗
                </a>
                {chain && (
                  <Link href={`/chains/${chain.id}/run?image=${run.image_id}`} className="btn btn-secondary btn-sm">
                    Run again ▶
                  </Link>
                )}
              </div>
            )}
          </div>

          <dl className="card grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 p-4 text-sm">
            <dt className="text-muted">Chain</dt>
            <dd className="min-w-0 truncate">
              {chain ? (
                <Link href={`/chains/${chain.id}`} className="font-semibold text-primary hover:underline">
                  {chain.name}
                </Link>
              ) : (
                <span className="text-muted">—</span>
              )}
            </dd>
            <dt className="text-muted">Started</dt>
            <dd>{formatDateTime(run.started_at)}</dd>
            <dt className="text-muted">Duration</dt>
            <dd className="tabular-nums">
              {run.finished_at ? formatMs(durationMs(run.started_at, run.finished_at)) : stale ? "Never finished" : "Still running"}
            </dd>
            <dt className="text-muted">Saved</dt>
            <dd className="tabular-nums">
              {run.caption_count} {run.caption_count === 1 ? "caption" : "captions"}
            </dd>
            <dt className="text-muted">Model calls</dt>
            <dd className="tabular-nums">{callCount}</dd>
          </dl>

          <section className="card p-4" aria-labelledby="run-captions">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h2 id="run-captions" className="font-bold">
                Captions
              </h2>
              {output.source === "parsed" && <span className="text-xs text-muted">From the last step · not saved</span>}
            </div>
            {output.captions.length > 0 ? (
              <CaptionList captions={output.captions} />
            ) : output.text ? (
              <Expandable label="Final output" text={output.text} open />
            ) : (
              <p className="text-sm text-muted">None.</p>
            )}
          </section>
        </div>

        {/* Right: steps and their model calls */}
        <section className="min-w-0" aria-labelledby="run-steps">
          <h2 id="run-steps" className="mb-2 text-lg font-bold">
            Steps
          </h2>
          {steps.length === 0 ? (
            <p className="card p-6 text-center text-sm text-muted">No model calls were logged for this run.</p>
          ) : (
            <ol className="space-y-3">
              {steps.map((step) => (
                <li key={step.position} className={`card space-y-2 p-3 sm:p-4 ${step.ok ? "" : "border-danger/50"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StepLabel order={step.position} name={step.name} />
                    {step.calls.length > 1 && <span className="text-xs text-muted">{step.calls.length} attempts</span>}
                  </div>
                  <ol className="space-y-2">
                    {step.calls.map((c) => (
                      <li
                        key={c.id}
                        className={`space-y-2 rounded-xl border border-border p-3 ${c.status === "ok" ? "" : "opacity-70"}`}
                        aria-label={`Attempt ${c.attempt}${c.status === "ok" ? "" : `, ${c.status}`}`}
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <CallStatusBadge status={c.status} />
                          <AttemptBadge attempt={c.attempt} />
                          <span className="min-w-0 truncate font-semibold" title={c.api_model_id}>
                            {prettyModel(c.api_model_id)}
                          </span>
                          <span className="tabular-nums text-muted">{formatMs(c.latency_ms)}</span>
                          <span className="tabular-nums text-muted">{tokens(c)}</span>
                        </div>
                        {c.error && (
                          <p className="whitespace-pre-wrap break-words rounded-lg bg-danger/10 p-2 font-mono text-xs text-danger">
                            {c.error}
                          </p>
                        )}
                        <div className="space-y-1.5">
                          <Expandable label="Prompt" text={c.prompt} />
                          <Expandable label="Output" text={c.response_text} />
                        </div>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
