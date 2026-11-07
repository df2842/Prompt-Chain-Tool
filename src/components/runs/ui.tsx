import Link from "next/link";
import { displayName } from "@/lib/format";
import type { Person } from "@/lib/runs";

/**
 * Small server-safe pieces shared by the Generate, Media and run detail
 * pages (no hooks, so client components can render them too). Kind badges
 * come from @/components/pipeline/badges.
 */

/** Avatar + name; falls back to a short user id when the profile is unknown. */
export function UserChip({ user, userId }: { user: Person | null; userId: string }) {
  const name = user ? displayName(user) : `User ${userId.slice(0, 8)}`;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5" title={user?.email ?? userId}>
      {user?.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-5 w-5 shrink-0 rounded-full bg-border" />
      ) : (
        <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-border text-[10px] font-bold text-muted">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Numbered caption list. */
export function CaptionList({ captions, className = "" }: { captions: string[]; className?: string }) {
  return (
    <ol className={`space-y-1.5 ${className}`}>
      {captions.map((c, i) => (
        <li key={`${i}-${c}`} className="flex gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm leading-snug">
          <span aria-hidden className="shrink-0 font-bold tabular-nums text-muted">
            {i + 1}.
          </span>
          <span className="min-w-0 break-words">{c}</span>
        </li>
      ))}
    </ol>
  );
}

const TABS = [
  { key: "steps", label: "Steps", path: "" },
  { key: "run", label: "Run ▶", path: "/run" },
  { key: "media", label: "Media", path: "/media" },
] as const;

/** Back link, page title and the chain's Steps / Run / Media tabs. */
export function ChainHeader({
  chainId,
  chainName,
  title,
  current,
}: {
  chainId: number;
  chainName: string;
  title: string;
  current: (typeof TABS)[number]["key"];
}) {
  return (
    <header className="mb-4 sm:mb-6">
      <Link href="/" className="btn btn-ghost btn-sm -ml-3 mb-1">
        ← All chains
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-muted">{chainName}</p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        </div>
        <nav aria-label="Chain pages" className="flex rounded-xl border border-border bg-card p-1 shadow-sm">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/chains/${chainId}${t.path}`}
              aria-current={t.key === current ? "page" : undefined}
              className={`btn btn-sm ${t.key === current ? "bg-primary text-primary-foreground" : "btn-ghost"}`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
