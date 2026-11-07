/** The other two apps that share this Supabase database. */
export const CAPTION_ARENA_URL = "https://hello-world-the-humor-project.vercel.app";
export const ADMIN_PANEL_URL = "https://admin-panel-the-humor-project.vercel.app";

/**
 * Where "Run" sends work: Caption Arena's chain-run API, which holds the
 * Gemini key. Override with CAPTION_ARENA_API_URL (e.g. http://localhost:3000
 * when running both apps locally).
 */
export function captionArenaApiUrl(): string {
  return (process.env.CAPTION_ARENA_API_URL || CAPTION_ARENA_URL).replace(/\/+$/, "");
}

/** The prompt chain Caption Arena itself runs for every upload. */
export const CAPTION_ARENA_CHAIN_SLUG = "describe-then-joke";
