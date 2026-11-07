import { PLACEHOLDER_TONE } from "@/components/pipeline/PromptBlock";
import { PLACEHOLDER_HELP, PLACEHOLDER_NOTES } from "@/components/pipeline/pipeline-utils";

/**
 * Collapsible list of the {{placeholders}} the chain runner fills in, with
 * one-line meanings. Native <details>, so it works with the keyboard and
 * without JavaScript. Server-safe (no hooks).
 */
export default function PlaceholderHelp({ hasMix }: { hasMix?: boolean }) {
  return (
    <details className="group rounded-xl border border-border bg-card text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-xl px-3 py-2 font-semibold hover:bg-border/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="inline-block transition group-open:rotate-90">
          ▸
        </span>
        Placeholders
        <code className={`ml-1 rounded px-1 font-mono text-xs ${PLACEHOLDER_TONE.known}`}>{"{{…}}"}</code>
      </summary>
      <div className="px-3 pb-3">
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[max-content_1fr]">
          {PLACEHOLDER_HELP.map((p) => (
            <div key={p.names} className="contents">
              <dt className="font-mono text-xs font-semibold break-words">{p.names}</dt>
              <dd className="text-xs text-muted">
                {p.meaning}
                {p.names === "{{style}}" && hasMix === false && " This chain has none, so it's empty."}
              </dd>
            </div>
          ))}
        </dl>
        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-muted">
          {PLACEHOLDER_NOTES.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}
