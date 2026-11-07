"use client";

import { useState, useTransition } from "react";
import { formatDate } from "@/lib/format";
import type { PhotoChoice, PhotoPage } from "@/lib/runs";
import { photoPage } from "./actions";

/** Paged grid of recent Caption Arena photos; click one to pick it. */
export default function PhotoPicker({
  initial,
  selected,
  onSelect,
  disabled,
}: {
  initial: PhotoPage;
  selected: PhotoChoice | null;
  onSelect: (photo: PhotoChoice) => void;
  disabled: boolean;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const go = (page: number) => {
    setError(null);
    startTransition(async () => {
      try {
        const res = await photoPage(page);
        if (res.ok) setData(res.data);
        else setError(res.error);
      } catch {
        setError("Couldn't load photos. Check your connection.");
      }
    });
  };

  if (data.photos.length === 0 && data.page === 1 && !selected) {
    return <p className="rounded-xl bg-background p-4 text-center text-sm text-muted">No photos yet. Upload one instead.</p>;
  }

  return (
    <div className="space-y-2">
      {selected && !data.photos.some((p) => p.id === selected.id) && (
        <p className="flex items-center gap-2 text-xs text-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={selected.url} alt="" className="h-8 w-8 shrink-0 rounded-md bg-border object-cover ring-2 ring-primary" />
          Selected: photo from {formatDate(selected.createdAt)}
        </p>
      )}
      <div
        className={`grid grid-cols-4 gap-1.5 sm:grid-cols-6 ${pending ? "opacity-60" : ""}`}
        aria-busy={pending}
      >
        {data.photos.map((p) => {
          const on = selected?.id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled || pending}
              onClick={() => onSelect(p)}
              aria-pressed={on}
              aria-label={`Photo from ${formatDate(p.createdAt)}`}
              className={`relative aspect-square overflow-hidden rounded-lg border-2 bg-border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed ${
                on ? "border-primary ring-2 ring-primary" : "border-transparent hover:border-primary/60"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt="" loading="lazy" className="h-full w-full object-cover" />
              {on && (
                <span aria-hidden className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || pending || data.page <= 1} onClick={() => go(data.page - 1)}>
          ← Newer
        </button>
        <span className="text-xs tabular-nums text-muted">{pending ? "Loading…" : `Page ${data.page}`}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={disabled || pending || !data.hasMore} onClick={() => go(data.page + 1)}>
          Older →
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
