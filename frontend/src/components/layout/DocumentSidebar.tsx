import type { DocumentItem, FileType } from "../../types/api";
import { formatClock, formatFileSize } from "../../utils/format";
import { StatusBadge, toneForDocumentStatus } from "../common/StatusBadge";
import { FileUpload, type DeletedDocumentSignal } from "../upload/FileUpload";

interface DocumentSidebarProps {
  documents: DocumentItem[];
  selectedId: string | null;
  loading: boolean;
  deletingId: string | null;
  deletedDocument?: DeletedDocumentSignal | null;
  isOpen: boolean;
  onClose: () => void;
  onSelect: (doc: DocumentItem) => void;
  onDelete: (documentId: string) => void;
  onUploadComplete: (doc: DocumentItem) => void;
}

function FileTypeIcon({ fileType }: { fileType: FileType }) {
  if (fileType === "pdf") {
    return (
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 text-blue-600"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      </span>
    );
  }

  if (fileType === "audio") {
    return (
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-600"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 18V6l10-2v12" />
          <circle cx="6.5" cy="18" r="2.5" />
          <circle cx="16.5" cy="16" r="2.5" />
        </svg>
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-600"
    >
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
        <rect x="3" y="5" width="14" height="14" rx="2" />
        <path strokeLinecap="round" strokeLinejoin="round" d="m17 10 4-2v8l-4-2v-4Z" />
      </svg>
    </span>
  );
}

export function DocumentSidebar({
  documents,
  selectedId,
  loading,
  deletingId,
  deletedDocument,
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
          className="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Document library"
        className={`fixed inset-y-0 left-0 z-40 flex w-[85vw] max-w-80 flex-col border-r border-slate-200 bg-slate-100 p-4 transition-transform lg:static lg:z-0 lg:w-80 lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-4 flex items-center justify-between lg:hidden">
          <span className="text-sm font-semibold text-slate-900">Library</span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-200/80 hover:text-slate-900"
          >
            Close
          </button>
        </div>

        <FileUpload
          compact
          documents={documents}
          deletedDocument={deletedDocument}
          onUploadComplete={onUploadComplete}
        />

        <div className="mt-5 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Uploaded Knowledge ({documents.length})
          </h2>
        </div>

        <div className="theme-scroll mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
          {loading && documents.length === 0 && (
            <div className="space-y-2" aria-label="Loading uploaded files">
              <div className="h-16 animate-pulse rounded-xl border border-slate-200 bg-white" />
              <div className="h-16 animate-pulse rounded-xl border border-slate-200 bg-white" />
            </div>
          )}

          {!loading && documents.length === 0 && (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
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
                    ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500/20 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    aria-current={active ? "true" : undefined}
                    onClick={() => {
                      onSelect(doc);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                  >
                    <FileTypeIcon fileType={doc.file_type} />
                    <div className="min-w-0 flex-1">
                      <p
                        title={doc.filename}
                        className={`truncate text-sm font-medium ${
                          active ? "text-blue-950" : "text-slate-900"
                        }`}
                      >
                        {doc.filename}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {renderMeta(doc)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={deleting}
                    aria-label={`Delete ${doc.filename}`}
                    title={`Delete ${doc.filename}`}
                    onClick={() => onDelete(doc.id)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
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

                <div className="mt-2.5 flex items-center justify-between">
                  <StatusBadge
                    label={doc.status}
                    tone={toneForDocumentStatus(doc.status)}
                  />
                  {doc.segment_count > 0 && (
                    <span className="text-[11px] text-slate-500">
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
