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
  onClearCitation?: () => void;
}

export function PdfViewerPanel({
  document,
  citationTarget,
  onClearCitation,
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
    <section className="theme-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">
            Extracted Document Text
          </h2>
          <p className="truncate text-xs text-slate-500" title={document.filename}>
            {document.filename} · {document.page_count ?? 0}{" "}
            {document.page_count === 1 ? "page" : "pages"} ·{" "}
            {formatFileSize(document.file_size)}
          </p>
        </div>

        {citationTarget && (
          <div className="flex items-center gap-2">
            <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
              Viewing citation from Page {citationTarget.pageNumber}
            </span>
            {onClearCitation && (
              <button
                type="button"
                onClick={onClearCitation}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {paragraphs.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">
          No extracted text is available for this document.
        </p>
      ) : (
        <div className="theme-inset theme-scroll mt-4 max-h-80 space-y-3 overflow-y-auto p-4">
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
                    ? "border border-blue-300 bg-blue-50 text-slate-900 ring-1 ring-blue-200"
                    : "bg-white text-slate-700"
                }`}
              >
                <span
                  className={`mr-2 text-[11px] font-semibold uppercase tracking-wide ${
                    isHighlighted ? "text-blue-700" : "text-slate-500"
                  }`}
                >
                  Section {idx + 1}
                </span>
                <p className="mt-1 whitespace-pre-line break-words">
                  {paragraph}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
