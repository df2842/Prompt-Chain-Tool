import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { requireAdmin } from "@/lib/admin";
import { displayName } from "@/lib/format";
import { ADMIN_PANEL_URL, CAPTION_ARENA_URL } from "@/lib/links";

/**
 * Shell for every tool page. requireAdmin() redirects visitors to /login and
 * non-superadmins to /denied before anything renders.
 */
export default async function ToolLayout({ children }: LayoutProps<"/">) {
  const { profile } = await requireAdmin();
  const name = displayName(profile);

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="sticky top-0 z-30 bg-header text-header-foreground shadow">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg text-base font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span aria-hidden>⛓️</span> Prompt Chain Tool
          </Link>
          <nav aria-label="Other apps" className="hidden items-center gap-1 text-sm md:flex">
            <a href={ADMIN_PANEL_URL} className="btn btn-sm btn-ghost text-header-foreground/80 hover:bg-white/10 hover:text-header-foreground">
              Admin Panel ↗
            </a>
            <a href={CAPTION_ARENA_URL} className="btn btn-sm btn-ghost text-header-foreground/80 hover:bg-white/10 hover:text-header-foreground">
              Caption Arena ↗
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <ThemeToggle />
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt=""
                title={name}
                referrerPolicy="no-referrer"
                className="hidden h-8 w-8 rounded-full sm:block"
              />
            ) : null}
            <form action="/auth/signout" method="post">
              <button type="submit" className="btn btn-sm bg-white/15 text-header-foreground hover:bg-white/25">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
