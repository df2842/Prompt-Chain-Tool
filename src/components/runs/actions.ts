"use server";

import { checkAdmin } from "@/lib/admin";
import { loadPhotoPage, type PhotoPage } from "@/lib/runs";

/** One page of recent Caption Arena photos for "Use an existing photo". */
export async function photoPage(page: unknown): Promise<{ ok: true; data: PhotoPage } | { ok: false; error: string }> {
  const auth = await checkAdmin();
  if (!auth.ok) return { ok: false, error: auth.error };
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > 1000) {
    return { ok: false, error: "That page doesn't exist." };
  }
  try {
    return { ok: true, data: await loadPhotoPage(auth.ctx.supabase, page) };
  } catch {
    return { ok: false, error: "Couldn't load photos. Try again." };
  }
}
