import { useEffect, useRef, useState } from "react";

import { generateSummary } from "../../api/summary";
import type { SummaryResponse } from "../../types/api";
import { StatusBadge } from "../common/StatusBadge";

interface SummaryPanelProps {
  documentId: string;
}

export function SummaryPanel({ documentId }: SummaryPanelProps) {
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<"cached" | "fresh" | null>(null);

  const activeDocRef = useRef(documentId);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    activeDocRef.current = documentId;
    abortRef.current?.abort();
    abortRef.current = null;

    setSummary(null);
    setLoading(false);
    setError(null);
    setSourceLabel(null);

    return () => {
      abortRef.current?.abort();
    };
  }, [documentId]);

  const handleGenerate = async (refresh: boolean) => {
    if (loading) return;
    const targetDocId = documentId;
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const res = await generateSummary(targetDocId, refresh, controller.signal);
      if (activeDocRef.current !== targetDocId) return;
      setSummary(res);
      setSourceLabel(refresh ? "fresh" : "cached");
    } catch (err: unknown) {
      if (
        activeDocRef.current !== targetDocId ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : "Failed to generate summary.";
      setError(message);
    } finally {
      if (activeDocRef.current === targetDocId) {
        setLoading(false);
      }
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">AI Summary</h2>
          <p className="text-xs text-slate-400">
            Synthesized from the full document or transcript
          </p>
        </div>

        <div className="flex items-center gap-2">
          {summary && sourceLabel && (
            <StatusBadge
              label={sourceLabel === "fresh" ? "Regenerated" : "Loaded"}
              tone="ok"
            />
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate(Boolean(summary))}
            className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading
              ? "Summarizing..."
              : summary
              ? "Refresh Summary"
              : "Generate Summary"}
          </button>
        </div>
      </div>

      {loading && (
        <div className="mt-4 space-y-2" aria-label="Loading summary">
          <div className="h-4 w-3/4 animate-pulse rounded bg-slate-800" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-800" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-slate-800" />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
        >
          {error}
        </div>
      )}

      {!loading && summary && (
        <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <p className="whitespace-pre-line text-sm leading-relaxed text-slate-200">
            {summary.content}
          </p>
          <p className="mt-3 text-[11px] text-slate-500">
            Model: {summary.model_name} · Updated{" "}
            {new Date(summary.updated_at).toLocaleString()}
          </p>
        </div>
      )}

      {!loading && !summary && !error && (
        <p className="mt-4 text-sm text-slate-400">
          Generate a structured overview covering the key topics and takeaways.
        </p>
      )}
    </section>
  );
}
