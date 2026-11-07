import { NextResponse, type NextRequest } from "next/server";
import { checkAdmin } from "@/lib/admin";
import { captionArenaApiUrl } from "@/lib/links";
import { parseCount, parseId, RUN_IMAGE_EXT, RUN_UPLOAD_MAX_BYTES, sniffImage, UUID } from "@/lib/runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "cache-control": "no-store" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers: NO_STORE });

/**
 * "Run chain" proxy. Caption Arena holds the Gemini key, so this route checks
 * the superadmin, re-validates the form, and forwards it to Caption Arena's
 * /api/chain-runs with the admin's own Supabase access token (RLS applies as
 * that admin there). The NDJSON progress stream comes back unchanged.
 *   chain_id      required id
 *   image_id      an existing photo (uuid), or
 *   file          a new JPEG/PNG/WebP photo, <= 4 MB (always saves captions)
 *   count         1-10 captions, default 5
 *   save_captions "1" to save captions to an existing photo
 */
export async function POST(request: NextRequest) {
  const auth = await checkAdmin();
  if (!auth.ok) return error(auth.error, auth.status);

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > RUN_UPLOAD_MAX_BYTES + 64 * 1024) return error("The photo must be 4 MB or smaller.", 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Could not read the form.", 400);
  }

  const chainId = parseId(form.get("chain_id"));
  if (!chainId) return error("Pick a prompt chain.", 400);
  const count = parseCount(form.get("count"));
  if (count === null) return error("Captions must be a number from 1 to 10.", 400);
  const save = form.get("save_captions");
  if (save !== null && save !== "0" && save !== "1") return error("save_captions must be 0 or 1.", 400);

  const imageId = form.get("image_id");
  const file = form.get("file");
  const hasImage = imageId !== null && imageId !== "";
  const hasFile = file !== null && file !== "";
  if (hasImage === hasFile) return error("Send exactly one photo: a new file or an existing photo.", 400);

  const out = new FormData();
  out.set("chain_id", String(chainId));
  out.set("count", String(count));
  if (hasImage) {
    if (typeof imageId !== "string" || !UUID.test(imageId)) return error("That photo id isn't valid.", 400);
    out.set("image_id", imageId.toLowerCase());
    if (save === "1") out.set("save_captions", "1");
  } else {
    if (!(file instanceof File) || file.size === 0) return error("No photo received.", 400);
    if (file.size > RUN_UPLOAD_MAX_BYTES) return error("The photo must be 4 MB or smaller.", 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type) return error("Use a JPEG, PNG or WebP image.", 415);
    out.set("file", new Blob([bytes], { type }), `photo.${RUN_IMAGE_EXT[type]}`);
    out.set("save_captions", "1"); // a new photo always keeps its captions
  }

  // checkAdmin() already validated the user with getUser(); this only reads the token to forward.
  const {
    data: { session },
  } = await auth.ctx.supabase.auth.getSession();
  if (!session?.access_token) return error("Your session expired. Sign in again.", 401);

  let upstream: Response;
  try {
    upstream = await fetch(`${captionArenaApiUrl()}/api/chain-runs`, {
      method: "POST",
      headers: { authorization: `Bearer ${session.access_token}`, accept: "application/x-ndjson" },
      body: out,
      cache: "no-store",
      signal: request.signal, // the browser gave up: stop waiting on Caption Arena too
    });
  } catch {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return error("Couldn't reach Caption Arena. Try again in a moment.", 502);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", ...NO_STORE },
  });
}
