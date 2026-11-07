import { BADGE_TONE } from "@/components/pipeline/badges";
import { isCaptionArenaChain, SETUP_MESSAGE } from "@/lib/chains";

/** "● Active" / "○ Off" plus "Used by Caption Arena". Server-safe (no hooks). */
export default function ChainBadges({ chain }: { chain: { slug: string; is_active: boolean } }) {
  return (
    <>
      {chain.is_active ? (
        <span className={`badge whitespace-nowrap ${BADGE_TONE.ok}`}>
          <span aria-hidden>●</span> Active
        </span>
      ) : (
        <span className={`badge whitespace-nowrap ${BADGE_TONE.neutral} text-muted`}>
          <span aria-hidden>○</span> Off
        </span>
      )}
      {isCaptionArenaChain(chain) && (
        <span
          className={`badge whitespace-nowrap ${BADGE_TONE.warn}`}
          title={
            chain.is_active
              ? "Caption Arena runs this chain for every upload."
              : "Off: Caption Arena uses its built-in prompts."
          }
        >
          <span aria-hidden>🎭</span> Used by Caption Arena
        </span>
      )}
    </>
  );
}

/** One-line notice while supabase/week8-chain-tool.sql hasn't been run (everything is read-only until then). */
export function SetupBanner() {
  return (
    <div
      role="status"
      className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <span className="font-bold">
        <span aria-hidden>🛠️</span> Setup needed:
      </span>{" "}
      {SETUP_MESSAGE} Until then, chains are read-only.
    </div>
  );
}
