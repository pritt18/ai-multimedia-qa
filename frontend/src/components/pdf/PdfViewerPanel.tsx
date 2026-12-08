import { useEffect, useMemo, useRef } from "react";

import type { DocumentDetail } from "../../types/api";
import { formatFileSize } from "../../utils/format";

export interface PdfCitationTarget {
  pageNumber: number;
  snippet: string;
  nonce: number;
}

interface PdfViewerPanelProps {
  document: DocumentDetail;
  citationTarget: PdfCitationTarget | null;
}

export function PdfViewerPanel({
  document,
  citationTarget,
}: PdfViewerPanelProps) {
  const sectionRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const paragraphs = useMemo(() => {
    const raw = document.extracted_text || "";
    return raw
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
  }, [document.extracted_text]);

  const highlightedIndex = useMemo(() => {
    if (!citationTarget) return -1;
    const needle = citationTarget.snippet.slice(0, 60).trim().toLowerCase();
    if (needle) {
      const matchIdx = paragraphs.findIndex((p) =>
        p.toLowerCase().includes(needle)
      );
      if (matchIdx !== -1) return matchIdx;
    }
    const pageIdx = citationTarget.pageNumber - 1;
    if (pageIdx >= 0 && pageIdx < paragraphs.length) {
      return pageIdx;
    }
    return -1;
  }, [citationTarget, paragraphs]);

  useEffect(() => {
    if (highlightedIndex >= 0) {
      const targetEl = sectionRefs.current[highlightedIndex];
      if (targetEl && typeof targetEl.scrollIntoView === "function") {
        targetEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  }, [highlightedIndex, citationTarget]);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-white">
            Extracted Document Text
          </h2>
          <p className="text-xs text-slate-400">
            {document.page_count ?? 0}{" "}
            {document.page_count === 1 ? "page" : "pages"} ·{" "}
            {formatFileSize(document.file_size)}
          </p>
        </div>

        {citationTarget && (
          <span className="rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-300">
            Viewing citation from Page {citationTarget.pageNumber}
          </span>
        )}
      </div>

      {paragraphs.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">
          No extracted text is available for this document.
        </p>
      ) : (
        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          {paragraphs.map((paragraph, idx) => {
            const isHighlighted = idx === highlightedIndex;
            return (
              <div
                key={idx}
                ref={(el) => {
                  sectionRefs.current[idx] = el;
                }}
                className={`rounded-lg p-3 text-sm leading-relaxed transition ${
                  isHighlighted
                    ? "border border-indigo-500/50 bg-indigo-500/15 text-white"
                    : "text-slate-300"
                }`}
              >
                <span className="mr-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Section {idx + 1}
                </span>
                <p className="mt-1 whitespace-pre-line">{paragraph}</p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
