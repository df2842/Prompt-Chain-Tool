/** What every server action returns: a message to show, or an error to show. */
export type ActionResult = { ok: true; message: string } | { ok: false; error: string };
