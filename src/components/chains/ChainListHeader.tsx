"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createChain } from "@/app/(tool)/chains/actions";
import ChainForm from "./ChainForm";

/**
 * Page title plus the "New chain" button, which opens the create form under
 * it. Creating a chain goes straight to its page to add steps; Cancel puts
 * focus back on the button.
 */
export default function ChainListHeader({ count, readOnly }: { count: number; readOnly: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Set once the chain exists, while its page loads (so the form can't be sent twice).
  const [opening, setOpening] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      buttonRef.current?.focus();
    }
  }, [open]);

  return (
    <div className="mb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Prompt chains</h1>
          <p className="text-sm text-muted">{count === 1 ? "1 chain" : `${count} chains`} · each step feeds the next</p>
        </div>
        {!open && (
          <button
            ref={buttonRef}
            type="button"
            className="btn btn-primary btn-lg"
            disabled={readOnly}
            title={readOnly ? "Run the week 8 SQL first" : undefined}
            onClick={() => setOpen(true)}
          >
            <span aria-hidden>＋</span> New chain
          </button>
        )}
      </div>

      {open && (
        <section aria-labelledby="new-chain-title" className="card mt-4 border-2 border-primary/40 p-4 sm:p-5">
          <h2 id="new-chain-title" className="mb-3 text-lg font-bold">
            New chain
          </h2>
          {opening ? (
            <p role="status" className="text-sm font-semibold">
              <span aria-hidden className="text-success">
                ✓{" "}
              </span>
              {opening} Opening it…
            </p>
          ) : (
            <ChainForm
              mode="create"
              initial={{ name: "", slug: "", description: "", is_active: true }}
              submitLabel="Create chain"
              pendingLabel="Creating…"
              save={async (values) => {
                const result = await createChain(values);
                if (result.ok) router.push(`/chains/${result.id}`);
                return result;
              }}
              onSaved={(result) => setOpening(result.message)}
              onCancel={() => setOpen(false)}
            />
          )}
        </section>
      )}
    </div>
  );
}
