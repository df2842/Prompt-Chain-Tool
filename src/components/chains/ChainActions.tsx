"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { deleteChain, duplicateChain, updateChain } from "@/app/(tool)/chains/actions";
import DeleteButton from "@/components/crud/DeleteButton";
import { CHAIN_LIMITS, slugify } from "@/lib/chains";
import ChainForm from "./ChainForm";
import { useToast } from "./Toast";

type Panel = "edit" | "copy" | null;

/**
 * The chain page's action row: Run, Media, Edit details, Duplicate, Delete.
 * Edit and Duplicate open an inline form under the row; closing one puts
 * focus back on the button that opened it. A successful delete redirects to
 * "/" from the server action, so only errors come back. The Caption Arena
 * chain can't be deleted (or re-slugged) here.
 */
export default function ChainActions({
  chain,
  stepCount,
  captionArena,
  readOnly,
}: {
  chain: { id: number; name: string; slug: string; description: string | null; is_active: boolean };
  stepCount: number;
  captionArena: boolean;
  readOnly: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [panel, setPanel] = useState<Panel>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const lastPanel = useRef<Panel>(null);

  useEffect(() => {
    if (panel) lastPanel.current = panel;
    else if (lastPanel.current) {
      (lastPanel.current === "edit" ? editRef : copyRef).current?.focus();
      lastPanel.current = null;
    }
  }, [panel]);

  const href = `/chains/${chain.id}`;
  const copyName = `Copy of ${chain.name}`.slice(0, CHAIN_LIMITS.name).trim();
  const noSteps = stepCount === 0;
  const withSteps = noSteps ? "" : ` and its ${stepCount === 1 ? "step" : `${stepCount} steps`}`;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {noSteps ? (
          <button type="button" disabled className="btn btn-primary" title="Add a step first">
            Run <span aria-hidden>▶</span>
          </button>
        ) : (
          <Link href={`${href}/run`} className="btn btn-primary">
            Run <span aria-hidden>▶</span>
          </Link>
        )}
        <Link href={`${href}/media`} className="btn btn-secondary">
          <span aria-hidden>🖼️</span> Media
        </Link>
        <button
          ref={editRef}
          type="button"
          className="btn btn-secondary"
          aria-expanded={panel === "edit"}
          disabled={readOnly}
          onClick={() => setPanel(panel === "edit" ? null : "edit")}
        >
          <span aria-hidden>✏️</span> Edit details
        </button>
        <button
          ref={copyRef}
          type="button"
          className="btn btn-secondary"
          aria-expanded={panel === "copy"}
          disabled={readOnly}
          onClick={() => setPanel(panel === "copy" ? null : "copy")}
        >
          <span aria-hidden>⧉</span> Duplicate
        </button>
        {captionArena ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <button type="button" disabled className="btn btn-secondary" aria-describedby="chain-delete-reason">
              <span aria-hidden>🗑️</span> Delete
            </button>
            <span id="chain-delete-reason" className="text-xs text-muted">
              Caption Arena runs this chain.
            </span>
          </span>
        ) : readOnly ? (
          <button type="button" disabled className="btn btn-secondary">
            <span aria-hidden>🗑️</span> Delete
          </button>
        ) : (
          <DeleteButton
            itemName={chain.name}
            confirmText={`Delete “${chain.name}”${withSteps}? Past runs and media are kept.`}
            deleteAction={() => deleteChain(chain.id)}
          />
        )}
      </div>

      {panel === "edit" && (
        <section aria-label="Edit chain details" className="card mt-3 border-2 border-primary/40 p-4 sm:p-5">
          <ChainForm
            mode="edit"
            initial={{
              name: chain.name,
              slug: chain.slug,
              description: chain.description ?? "",
              is_active: chain.is_active,
            }}
            slugLocked={captionArena}
            captionArena={captionArena}
            submitLabel="Save details"
            pendingLabel="Saving…"
            save={(values) => updateChain(chain.id, values)}
            onSaved={(result) => {
              toast(result);
              setPanel(null);
            }}
            onCancel={() => setPanel(null)}
          />
        </section>
      )}

      {panel === "copy" && (
        <section aria-labelledby="copy-chain-title" className="card mt-3 border-2 border-primary/40 p-4 sm:p-5">
          <h2 id="copy-chain-title" className="mb-3 text-base font-bold">
            Duplicate with all steps
          </h2>
          <ChainForm
            mode="copy"
            initial={{ name: copyName, slug: slugify(copyName), description: "", is_active: true }}
            submitLabel="Duplicate"
            pendingLabel="Copying…"
            save={async (values) => {
              const result = await duplicateChain(chain.id, { name: values.name, slug: values.slug });
              if (result.ok) router.push(`/chains/${result.id}`);
              return result;
            }}
            onSaved={(result) => {
              toast(result);
              setPanel(null);
            }}
            onCancel={() => setPanel(null)}
          />
        </section>
      )}
    </div>
  );
}
