import { useEffect, useRef, useState } from "react";

import { generateSummary } from "../../api/summary";
import type { SummaryResponse } from "../../types/api";
import { CopyButton } from "../common/CopyButton";
import { MarkdownRenderer } from "../common/MarkdownRenderer";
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
    <section className="theme-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">AI Summary</h2>
          <p className="text-xs text-slate-500">
            Synthesized from the full document or transcript
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary && sourceLabel && (
            <StatusBadge
              label={sourceLabel === "fresh" ? "Regenerated" : "Loaded"}
              tone="ok"
            />
          )}

          {summary && !loading && (
            <CopyButton
              text={summary.content}
              ariaLabel="Copy summary"
            />
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate(Boolean(summary))}
            className="theme-btn-soft min-h-[34px] px-3.5 py-2 text-xs"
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
        <div
          className="theme-inset mt-4 space-y-2.5 p-4"
          aria-label="Loading summary"
          aria-live="polite"
        >
          <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-full animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-5/6 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200" />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="theme-alert-error mt-4 px-3.5 py-2.5 text-xs"
        >
          {error}
        </div>
      )}

      {!loading && summary && (
        <div className="theme-inset theme-scroll mt-4 max-h-96 overflow-y-auto p-4">
          <MarkdownRenderer content={summary.content} />
          <p className="mt-4 border-t border-slate-200 pt-2.5 text-[11px] text-slate-500">
            Model: {summary.model_name} · Updated{" "}
            {new Date(summary.updated_at).toLocaleString()}
          </p>
        </div>
      )}

      {!loading && !summary && !error && (
        <p className="mt-4 text-sm text-slate-500">
          Generate a structured overview covering the main topics and key takeaways.
        </p>
      )}
    </section>
  );
}
