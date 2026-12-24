"use client";
import { OFFLINE_MESSAGE, useStore } from "@/lib/store";

/**
 * Persistent, non-dismissible status banner rendered on every page.
 * - Offline (backend unreachable, demo flag off): honest server-unavailable
 *   notice with a Retry button that re-runs the health check.
 * - Demo (NEXT_PUBLIC_DEMO_MODE=1 only): fake-data warning so demo mode can
 *   never be mistaken for the real site.
 * Fixed to the bottom so it stays visible while scrolling without breaking
 * the sticky site/dashboard headers; a spacer keeps page-end content clear.
 */
export default function StatusBanner() {
  const { offline, demoMode, retryBackend, retrying } = useStore();

  if (demoMode) {
    return (
      <>
        <div
          role="status"
          className="fixed inset-x-0 bottom-0 z-40 bg-amber-400 px-4 py-2.5 text-center text-sm font-bold text-amber-950 shadow-[0_-4px_24px_rgba(0,0,0,0.18)]"
        >
          Demo mode — fake data, not real accounts
        </div>
        <div aria-hidden className="h-11" />
      </>
    );
  }

  if (!offline) return null;

  return (
    <>
      <div
        role="alert"
        className="fixed inset-x-0 bottom-0 z-40 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 bg-red-600 px-4 py-3 text-center text-sm font-semibold text-white shadow-[0_-4px_24px_rgba(0,0,0,0.25)]"
      >
        <span>{OFFLINE_MESSAGE}</span>
        <button
          type="button"
          onClick={() => void retryBackend()}
          disabled={retrying}
          className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-red-700 transition hover:bg-red-50 disabled:cursor-wait disabled:opacity-60"
        >
          {retrying ? "Retrying…" : "Retry"}
        </button>
      </div>
      <div aria-hidden className="h-24 sm:h-16" />
    </>
  );
}
