import type { DocumentItem } from "../../types/api";
import { formatClock, formatFileSize } from "../../utils/format";
import { StatusBadge, toneForDocumentStatus } from "../common/StatusBadge";
import { FileUpload } from "../upload/FileUpload";

interface DocumentSidebarProps {
  documents: DocumentItem[];
  selectedId: string | null;
  loading: boolean;
  deletingId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSelect: (doc: DocumentItem) => void;
  onDelete: (documentId: string) => void;
  onUploadComplete: (doc: DocumentItem) => void;
}

export function DocumentSidebar({
  documents,
  selectedId,
  loading,
  deletingId,
  isOpen,
  onClose,
  onSelect,
  onDelete,
  onUploadComplete,
}: DocumentSidebarProps) {
  const renderMeta = (doc: DocumentItem) => {
    const parts = [doc.file_type.toUpperCase(), formatFileSize(doc.file_size)];
    if (doc.file_type === "pdf" && doc.page_count) {
      parts.push(`${doc.page_count} pg`);
    } else if (doc.duration_seconds) {
      parts.push(formatClock(doc.duration_seconds));
    }
    return parts.join(" · ");
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/70 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Document library"
        className={`fixed inset-y-0 left-0 z-40 flex w-80 flex-col border-r border-slate-800 bg-slate-950 p-4 transition-transform lg:static lg:z-0 lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-4 flex items-center justify-between lg:hidden">
          <span className="text-sm font-semibold text-white">Library</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            Close
          </button>
        </div>

        <FileUpload compact onUploadComplete={onUploadComplete} />

        <div className="mt-5 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Uploaded Knowledge ({documents.length})
          </h2>
        </div>

        <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
          {loading && documents.length === 0 && (
            <div className="space-y-2">
              <div className="h-16 animate-pulse rounded-xl bg-slate-900" />
              <div className="h-16 animate-pulse rounded-xl bg-slate-900" />
            </div>
          )}

          {!loading && documents.length === 0 && (
            <p className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-4 text-center text-xs text-slate-400">
              No files uploaded yet. Add a PDF, audio, or video file above.
            </p>
          )}

          {documents.map((doc) => {
            const active = doc.id === selectedId;
            const deleting = deletingId === doc.id;
            return (
              <div
                key={doc.id}
                className={`group rounded-xl border p-3 transition ${
                  active
                    ? "border-indigo-500/60 bg-indigo-500/10"
                    : "border-slate-800 bg-slate-900/50 hover:border-slate-700 hover:bg-slate-900"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(doc);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-sm font-medium text-white">
                      {doc.filename}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {renderMeta(doc)}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={deleting}
                    aria-label={`Delete ${doc.filename}`}
                    onClick={() => onDelete(doc.id)}
                    className="rounded-md p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-40"
                  >
                    <svg
                      className="h-4 w-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M6 7h12m-9 0V5h6v2m-7 3v7m4-7v7m4-7v7M7 7l1 12a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-12"
                      />
                    </svg>
                  </button>
                </div>

                <div className="mt-2 flex items-center justify-between">
                  <StatusBadge
                    label={doc.status}
                    tone={toneForDocumentStatus(doc.status)}
                  />
                  {doc.segment_count > 0 && (
                    <span className="text-[11px] text-slate-400">
                      {doc.segment_count} segments
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </>
  );
}
