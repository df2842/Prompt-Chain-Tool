import Link from "next/link";
import { KindBadge, RequestStatusBadge } from "@/components/pipeline/badges";
import { UserChip } from "@/components/runs/ui";
import { formatDateTime, timeAgo } from "@/lib/format";
import { RUN_STALE_MS, type MediaItem } from "@/lib/runs";

const SHOWN_CAPTIONS = 3;

/**
 * One run of a chain as a gallery card: the photo it ran on, on top, and the
 * captions it produced underneath. The whole card opens the run's details.
 * Shared by the chain's Media page and the preview on the chain's own page.
 */
export default function MediaCard({ item, now }: { item: MediaItem; now: number }) {
  const { output } = item;
  const stale = item.status === "running" && now - new Date(item.started_at).getTime() > RUN_STALE_MS;
  const extra = output.captions.length - SHOWN_CAPTIONS;
  return (
    <li className="card relative flex min-w-0 flex-col overflow-hidden transition focus-within:ring-2 focus-within:ring-primary hover:ring-2 hover:ring-primary/60">
      <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden bg-border">
        {item.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={item.imageUrl} alt="Photo this run used" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <span className="grid h-full w-full place-items-center text-4xl" title="No photo (deleted?)">
            🖼️
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <KindBadge kind={item.kind} />
          <RequestStatusBadge status={item.status} stale={stale} />
        </div>
        {output.captions.length > 0 ? (
          <ul className="space-y-1 text-sm">
            {output.captions.slice(0, SHOWN_CAPTIONS).map((c, i) => (
              <li key={`${i}-${c}`} className="line-clamp-2 break-words">
                “{c}”
              </li>
            ))}
            {(extra > 0 || output.source === "parsed") && (
              <li className="text-xs text-muted">
                {extra > 0 ? `+${extra} more` : ""}
                {extra > 0 && output.source === "parsed" ? " · " : ""}
                {output.source === "parsed" ? "preview only, not added to the photo" : ""}
              </li>
            )}
          </ul>
        ) : item.status === "failed" && item.error ? (
          <p className="line-clamp-3 break-words text-xs text-danger">{item.error}</p>
        ) : output.text ? (
          <p className="line-clamp-3 break-words text-xs text-muted">{output.text}</p>
        ) : (
          <p className="text-xs text-muted">
            {item.status === "running" ? (stale ? "Never finished" : "Still running") : "No captions"}
          </p>
        )}
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          {/* Stretched link: the whole card opens the run. */}
          <Link
            href={`/runs/${item.id}`}
            className="shrink-0 font-semibold text-foreground after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none"
            title={formatDateTime(item.started_at)}
          >
            <time dateTime={item.started_at}>{timeAgo(item.started_at, now)}</time>
            <span className="sr-only">: open run</span>
          </Link>
          <span aria-hidden>·</span>
          <UserChip user={item.user} userId={item.user_id} />
        </p>
      </div>
    </li>
  );
}
