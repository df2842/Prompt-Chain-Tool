import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import SetupNotice from "@/components/SetupNotice";
import EmptyState from "@/components/charts/EmptyState";
import ChainActions from "@/components/chains/ChainActions";
import ChainBadges, { SetupBanner } from "@/components/chains/ChainBadges";
import PlaceholderHelp from "@/components/chains/PlaceholderHelp";
import StepList from "@/components/chains/StepList";
import { ToastProvider } from "@/components/chains/Toast";
import MediaCard from "@/components/runs/MediaCard";
import { requireAdmin } from "@/lib/admin";
import {
  chainToolReady,
  isCaptionArenaChain,
  loadChainDetail,
  MAX_STEPS,
  parseId,
  SchemaMissingError,
  type ChainDetail,
} from "@/lib/chains";
import { compactNumber, formatDateTime, timeAgo } from "@/lib/format";
import { loadChainMedia, type MediaItem } from "@/lib/runs";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

/** Cached per request, so the tab title and the page share one auth check and one load. */
const admin = cache(requireAdmin);
const getChain = cache(async (id: number) => loadChainDetail((await admin()).supabase, id));

/** Tab title = the chain's name. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = parseId((await params).id);
  if (id === null) return { title: "Prompt chain" };
  await admin(); // non-admins are redirected, never shown the name
  const detail = await getChain(id).catch(() => null);
  return { title: detail?.chain.name ?? "Prompt chain" };
}

/** How many recent runs the chain page previews before "See all". */
const PREVIEW_MEDIA = 3;

/** Request time, read once per render so every "x ago" agrees. */
function requestTime(): number {
  return Date.now();
}

export default async function ChainPage({ params }: Props) {
  const { supabase } = await admin();
  const id = parseId((await params).id);
  if (id === null) notFound();

  let detail: ChainDetail | null = null;
  let missing = false;
  let error: string | null = null;
  const [loaded, ready] = await Promise.all([getChain(id).catch((err: unknown) => err), chainToolReady(supabase)]);
  if (loaded instanceof SchemaMissingError) missing = true;
  else if (loaded instanceof Error) error = loaded.message || "Unknown error.";
  else detail = loaded as ChainDetail | null;
  if (!missing && !error && !detail) notFound();
  // Newest media this chain generated, shown right on the chain's page. A failure only hides the preview.
  const preview: MediaItem[] = detail
    ? await loadChainMedia(supabase, id, { kind: "", status: "", page: 1 })
        .then((m) => m.items.slice(0, PREVIEW_MEDIA))
        .catch(() => [])
    : [];
  const now = requestTime();

  const back = (
    <Link href="/" className="btn btn-ghost btn-sm -ml-3 mb-2">
      <span aria-hidden>←</span> All chains
    </Link>
  );

  if (!detail) {
    return (
      <div className="mx-auto max-w-4xl">
        {back}
        {missing ? (
          <SetupNotice what="The prompt chain tables" />
        ) : (
          <p role="alert" className="card border-danger/50 p-4 text-sm text-danger">
            Couldn&apos;t load this chain: {error}
          </p>
        )}
      </div>
    );
  }

  const { chain, steps, runs, lastRunAt, weightedFlavors } = detail;
  const captionArena = isCaptionArenaChain(chain);

  return (
    <ToastProvider>
      {/* pb-24 keeps the fixed toast off the last buttons when scrolled to the bottom. */}
      <div className="mx-auto max-w-4xl pb-24">
        {back}
        {!ready && <SetupBanner />}

        <header className="mb-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="min-w-0 break-words text-2xl font-bold tracking-tight sm:text-3xl">{chain.name}</h1>
            <ChainBadges chain={chain} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
            <span className="break-all font-mono text-xs">{chain.slug}</span>
            <span aria-hidden>·</span>
            <span>
              {runs === null ? "—" : compactNumber(runs)} {runs === 1 ? "run" : "runs"}
            </span>
            {lastRunAt && (
              <>
                <span aria-hidden>·</span>
                <span>
                  last{" "}
                  <time dateTime={lastRunAt} title={formatDateTime(lastRunAt)}>
                    {timeAgo(lastRunAt, now)}
                  </time>
                </span>
              </>
            )}
          </p>
          {chain.description && <p className="mt-2 max-w-3xl break-words text-sm">{chain.description}</p>}
          <div className="mt-4">
            <ChainActions
              chain={{
                id: chain.id,
                name: chain.name,
                slug: chain.slug,
                description: chain.description,
                is_active: chain.is_active,
              }}
              stepCount={steps.length}
              captionArena={captionArena}
              readOnly={!ready}
            />
          </div>
        </header>

        <section aria-labelledby="media-title" className="mb-8">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="media-title" className="text-xl font-bold">
              Media generated by this chain{" "}
              <span className="text-sm font-normal text-muted">
                {runs === null ? "" : `${compactNumber(runs)} ${runs === 1 ? "run" : "runs"}`}
              </span>
            </h2>
            {preview.length > 0 && (
              <Link href={`/chains/${chain.id}/media`} className="text-sm font-semibold text-primary hover:underline">
                See all media <span aria-hidden>→</span>
              </Link>
            )}
          </div>
          {preview.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-3">
              {preview.map((item) => (
                <MediaCard key={item.id} item={item} now={now} />
              ))}
            </ul>
          ) : (
            <div className="card p-2">
              <EmptyState icon="🖼️" title="This chain has not generated anything yet">
                Run it on a photo. The photo and the captions it writes show up here and under Media.
              </EmptyState>
              {steps.length > 0 && (
                <div className="flex justify-center pb-6">
                  <Link href={`/chains/${chain.id}/run`} className="btn btn-primary">
                    Run this chain <span aria-hidden>▶</span>
                  </Link>
                </div>
              )}
            </div>
          )}
        </section>

        <section aria-labelledby="steps-title">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="steps-title" className="text-xl font-bold">
              Steps{" "}
              <span className="text-sm font-normal text-muted">
                {steps.length} of {MAX_STEPS}
              </span>
            </h2>
            <p className="text-xs text-muted">Each step&apos;s output feeds the next.</p>
          </div>
          {captionArena && (
            <p role="note" className="mb-3 break-words text-sm text-muted">
              <span aria-hidden>ℹ️</span> Caption Arena uploads use this chain&apos;s first photo step and first text
              step, and fill only <code className="font-mono text-xs">{"{{description}}"}</code>,{" "}
              <code className="font-mono text-xs">{"{{count}}"}</code> and{" "}
              <code className="font-mono text-xs">{"{{style}}"}</code>.
            </p>
          )}
          <div className="mb-3">
            <PlaceholderHelp hasMix={weightedFlavors > 0} />
          </div>
          <StepList chainId={chain.id} steps={steps} readOnly={!ready} />
        </section>
      </div>
    </ToastProvider>
  );
}
