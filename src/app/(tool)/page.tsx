import Link from "next/link";
import SetupNotice from "@/components/SetupNotice";
import EmptyState from "@/components/charts/EmptyState";
import ChainBadges, { SetupBanner } from "@/components/chains/ChainBadges";
import ChainListHeader from "@/components/chains/ChainListHeader";
import { requireAdmin, type Supabase } from "@/lib/admin";
import { chainToolReady, loadChainList, SchemaMissingError, type ChainSummary } from "@/lib/chains";
import { compactNumber, formatDateTime, timeAgo } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Prompt chains" };

/** Request time, read once per render so every "x ago" agrees. */
function requestTime(): number {
  return Date.now();
}

type Loaded = { chains: ChainSummary[]; missing: boolean; error: string | null };

async function load(supabase: Supabase): Promise<Loaded> {
  try {
    return { chains: await loadChainList(supabase), missing: false, error: null };
  } catch (err) {
    if (err instanceof SchemaMissingError) return { chains: [], missing: true, error: null };
    return { chains: [], missing: false, error: err instanceof Error && err.message ? err.message : "Unknown error." };
  }
}

function ChainCard({ chain, now }: { chain: ChainSummary; now: number }) {
  const href = `/chains/${chain.id}`;
  const sr = <span className="sr-only"> {chain.name}</span>;
  return (
    <article className="card flex min-w-0 flex-col p-4" aria-labelledby={`chain-${chain.id}`}>
      <h2 id={`chain-${chain.id}`} className="min-w-0 break-words text-base font-bold leading-snug">
        <Link
          href={href}
          className="rounded hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary"
        >
          {chain.name}
        </Link>
      </h2>
      <p className="break-all font-mono text-xs text-muted">{chain.slug}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <ChainBadges chain={chain} />
      </div>
      {chain.description && <p className="mt-2 line-clamp-2 text-sm text-muted">{chain.description}</p>}
      <p className="mt-2 flex flex-wrap gap-x-2 text-xs text-muted">
        <span>
          <span className="font-semibold text-foreground">{chain.steps}</span> {chain.steps === 1 ? "step" : "steps"}
        </span>
        <span aria-hidden>·</span>
        <span>
          <span className="font-semibold text-foreground">{chain.runs === null ? "—" : compactNumber(chain.runs)}</span>{" "}
          {chain.runs === 1 ? "run" : "runs"}
        </span>
        {chain.lastRunAt && (
          <>
            <span aria-hidden>·</span>
            <span>
              last{" "}
              <time dateTime={chain.lastRunAt} title={formatDateTime(chain.lastRunAt)}>
                {timeAgo(chain.lastRunAt, now)}
              </time>
            </span>
          </>
        )}
      </p>
      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Link href={href} className="btn btn-secondary btn-sm">
          Open{sr}
        </Link>
        {chain.steps === 0 ? (
          <button type="button" disabled className="btn btn-primary btn-sm" title="Add a step first">
            Run <span aria-hidden>▶</span>
            {sr}
          </button>
        ) : (
          <Link href={`${href}/run`} className="btn btn-primary btn-sm">
            Run <span aria-hidden>▶</span>
            {sr}
          </Link>
        )}
        <Link href={`${href}/media`} className="btn btn-secondary btn-sm">
          <span aria-hidden>🖼️</span> Media{sr}
        </Link>
      </div>
    </article>
  );
}

export default async function ChainsPage() {
  const { supabase } = await requireAdmin();
  const [{ chains, missing, error }, ready] = await Promise.all([load(supabase), chainToolReady(supabase)]);
  const now = requestTime();

  return (
    <div>
      {!ready && !missing && <SetupBanner />}
      <ChainListHeader count={chains.length} readOnly={!ready || missing} />

      {missing && <SetupNotice what="The prompt chain tables" />}
      {error && (
        <p role="alert" className="card border-danger/50 p-4 text-sm text-danger">
          Couldn&apos;t load the chains: {error}
        </p>
      )}

      {!missing && !error && chains.length === 0 && (
        <EmptyState icon="⛓️" title="No prompt chains yet">
          Create one, add steps, then run it on a photo.
        </EmptyState>
      )}

      {chains.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {chains.map((chain) => (
            <ChainCard key={chain.id} chain={chain} now={now} />
          ))}
        </div>
      )}
    </div>
  );
}
