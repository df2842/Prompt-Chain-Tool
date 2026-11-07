"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ActionResult } from "@/lib/action";

type Toast = { result: ActionResult; key: number };

const ToastContext = createContext<(result: ActionResult) => void>(() => {});

/** Shows a result in the page's toast (and announces it to screen readers). */
export function useToast() {
  return useContext(ToastContext);
}

const SUCCESS_MS = 4000;

/**
 * One live region for a page's action results (reorder, save, delete...),
 * pinned to the bottom of the screen so the message is visible wherever the
 * admin is scrolled. The region is always in the DOM, so changes to it are
 * announced. Successes fade after a few seconds; errors stay until closed.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    if (!toast?.result.ok) return;
    const timer = setTimeout(() => setToast(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={(result) => setToast({ result, key: Date.now() })}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4"
      >
        {toast && (
          <div
            key={toast.key}
            role={toast.result.ok ? undefined : "alert"}
            className={`pointer-events-auto flex max-w-lg items-start gap-3 rounded-2xl border-2 bg-card px-4 py-3 text-sm font-semibold shadow-lg ${
              toast.result.ok ? "border-success/60" : "border-danger/60 text-danger"
            }`}
          >
            <span className="min-w-0 break-words">
              {toast.result.ok ? (
                <>
                  <span aria-hidden className="text-success">
                    ✓{" "}
                  </span>
                  {toast.result.message}
                </>
              ) : (
                toast.result.error
              )}
            </span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="btn btn-ghost btn-sm -my-1 -mr-2 h-7 shrink-0 px-2"
            >
              <span aria-hidden>✕</span>
              <span className="sr-only">Dismiss message</span>
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
