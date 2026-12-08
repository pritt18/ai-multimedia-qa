import { useCallback, useEffect, useRef, useState } from "react";

import { fetchHealth } from "./api/client";
import { deleteDocument, getDocument, listDocuments } from "./api/documents";
import { ChatPanel } from "./components/chat/ChatPanel";
import { ConfirmDialog } from "./components/common/ConfirmDialog";
import { EmptyState } from "./components/common/EmptyState";
import { StatusBadge, toneForDocumentStatus } from "./components/common/StatusBadge";
import { DocumentSidebar } from "./components/layout/DocumentSidebar";
import { Header } from "./components/layout/Header";
import { MediaPlayer } from "./components/media/MediaPlayer";
import { TimestampSearch } from "./components/media/TimestampSearch";
import { TranscriptPanel } from "./components/media/TranscriptPanel";
import {
  PdfViewerPanel,
  type PdfCitationTarget,
} from "./components/pdf/PdfViewerPanel";
import { SummaryPanel } from "./components/summary/SummaryPanel";
import {
  FileUpload,
  type DeletedDocumentSignal,
} from "./components/upload/FileUpload";
import { useDocumentPolling } from "./hooks/useDocumentPolling";
import { useMediaSeek } from "./hooks/useMediaSeek";
import type {
  DocumentDetail,
  DocumentItem,
  DocumentStatusResponse,
  HealthResponse,
} from "./types/api";
import { formatClock, formatFileSize } from "./utils/format";

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<DocumentDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<DocumentItem | null>(
    null
  );
  const [deletedNoticeTarget, setDeletedNoticeTarget] =
    useState<DeletedDocumentSignal | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [citationTarget, setCitationTarget] = useState<PdfCitationTarget | null>(
    null
  );
  const { seekRequest, seekTo, resetSeek } = useMediaSeek();

  const activeSelectedIdRef = useRef<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  const selectedDoc = documents.find((d) => d.id === selectedId) ?? null;

  const loadDocuments = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await listDocuments(signal);
      setDocuments(res.items);
    } catch {
      // Handled gracefully alongside health check
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  const loadHealthAndLibrary = useCallback(
    (signal?: AbortSignal) => {
      setHealthLoading(true);
      fetchHealth(signal)
        .then((data) => {
          setHealth(data);
          setHealthError(null);
        })
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") return;
          setHealthError(
            err instanceof Error ? err.message : "Unable to reach backend"
          );
        })
        .finally(() => {
          setHealthLoading(false);
        });

      void loadDocuments(signal);
    },
    [loadDocuments]
  );

  const loadDocumentDetail = useCallback(async (documentId: string) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setLoadingDetail(true);
    setDetailError(null);

    try {
      const detail = await getDocument(documentId, controller.signal);
      if (activeSelectedIdRef.current !== documentId) return;
      setSelectedDetail(detail);
    } catch (err: unknown) {
      if (
        activeSelectedIdRef.current !== documentId ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : "Failed to load document details.";
      setDetailError(msg);
      setSelectedDetail(null);
    } finally {
      if (activeSelectedIdRef.current === documentId) {
        setLoadingDetail(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHealthAndLibrary(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadHealthAndLibrary]);

  useEffect(() => {
    activeSelectedIdRef.current = selectedId;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;

    setCitationTarget(null);
    resetSeek();
    setSelectedDetail(null);
    setDetailError(null);

    if (!selectedId) {
      setLoadingDetail(false);
      return;
    }

    void loadDocumentDetail(selectedId);
    return () => {
      detailAbortRef.current?.abort();
    };
  }, [selectedId, loadDocumentDetail, resetSeek]);

  const handlePollingUpdate = useCallback(
    (statusRes: DocumentStatusResponse) => {
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.id === statusRes.id
            ? {
                ...doc,
                status: statusRes.status,
                error_message: statusRes.error_message,
                updated_at: statusRes.updated_at,
              }
            : doc
        )
      );

      if (statusRes.status === "ready" || statusRes.status === "failed") {
        void loadDocuments();
        if (activeSelectedIdRef.current === statusRes.id) {
          void loadDocumentDetail(statusRes.id);
        }
      }
    },
    [loadDocuments, loadDocumentDetail]
  );

  useDocumentPolling({
    documentId: selectedDoc?.id ?? null,
    status: selectedDoc?.status ?? null,
    onUpdate: handlePollingUpdate,
  });

  const handleUploadComplete = (created: DocumentItem) => {
    setDocuments((prev) => [created, ...prev]);
    setSelectedId(created.id);
  };

  const handleSelectDocument = (doc: DocumentItem) => {
    setSelectedId(doc.id);
  };

  const requestDeleteDocument = (documentId: string) => {
    const doc = documents.find((d) => d.id === documentId);
    if (doc) {
      setPendingDeleteDoc(doc);
    }
  };

  const confirmDeleteDocument = async () => {
    if (!pendingDeleteDoc) return;
    const targetId = pendingDeleteDoc.id;
    setDeletingId(targetId);

    try {
      await deleteDocument(targetId);
      setDocuments((prev) => prev.filter((d) => d.id !== targetId));
      setDeletedNoticeTarget({
        id: targetId,
        nonce: Date.now() + Math.random(),
      });
      if (activeSelectedIdRef.current === targetId) {
        setSelectedId(null);
        setSelectedDetail(null);
      }
      setPendingDeleteDoc(null);
    } catch (err: unknown) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to delete document."
      );
      setPendingDeleteDoc(null);
    } finally {
      setDeletingId(null);
    }
  };

  const handleSelectPageCitation = (pageNumber: number, snippet: string) => {
    setCitationTarget({
      pageNumber,
      snippet,
      nonce: Date.now() + Math.random(),
    });
  };

  const renderDocumentHeader = (doc: DocumentItem) => (
    <div className="theme-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            title={doc.filename}
            className="truncate text-base font-semibold text-slate-900 sm:text-lg"
          >
            {doc.filename}
          </h2>
          <StatusBadge
            label={doc.status}
            tone={toneForDocumentStatus(doc.status)}
          />
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {doc.file_type.toUpperCase()} · {formatFileSize(doc.file_size)}
          {doc.page_count ? ` · ${doc.page_count} pages` : ""}
          {doc.duration_seconds ? ` · ${formatClock(doc.duration_seconds)}` : ""}
        </p>
      </div>

      <button
        type="button"
        disabled={deletingId === doc.id}
        onClick={() => requestDeleteDocument(doc.id)}
        className="theme-btn-secondary min-h-[36px] px-3 py-1.5 text-xs hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
      >
        {deletingId === doc.id ? "Deleting..." : "Delete File"}
      </button>
    </div>
  );

  const renderWorkspace = () => {
    if (!selectedDoc) {
      return (
        <div className="mx-auto max-w-2xl space-y-6 py-4 sm:py-6">
          <EmptyState
            title="Select or upload a file to get started"
            description="Upload PDFs, audio recordings, or videos to generate summaries, ask grounded questions, and jump directly to cited moments."
          />
          <FileUpload onUploadComplete={handleUploadComplete} />
        </div>
      );
    }

    if (
      selectedDoc.status === "pending" ||
      selectedDoc.status === "processing"
    ) {
      return (
        <div className="space-y-6">
          {renderDocumentHeader(selectedDoc)}
          <div
            role="status"
            aria-live="polite"
            className="theme-alert-warn rounded-2xl p-6"
          >
            <p className="text-sm font-semibold text-amber-900">
              Processing &ldquo;{selectedDoc.filename}&rdquo;...
            </p>
            <p className="mt-1 text-xs text-amber-800">
              {selectedDoc.file_type === "pdf"
                ? "Extracting page text and building vector embeddings."
                : "Transcribing speech with timestamps and indexing segments."}
            </p>
          </div>
        </div>
      );
    }

    if (selectedDoc.status === "failed") {
      return (
        <div className="space-y-6">
          {renderDocumentHeader(selectedDoc)}
          <div
            role="alert"
            className="theme-alert-error rounded-2xl p-6"
          >
            <p className="text-sm font-semibold text-rose-900">
              Processing failed for &ldquo;{selectedDoc.filename}&rdquo;
            </p>
            <p className="mt-1 text-xs text-rose-700">
              {selectedDoc.error_message ||
                "An unexpected error occurred while processing this file."}
            </p>
          </div>
          <FileUpload onUploadComplete={handleUploadComplete} />
        </div>
      );
    }

    if (loadingDetail && !selectedDetail) {
      return (
        <div className="space-y-4" aria-label="Loading document details">
          {renderDocumentHeader(selectedDoc)}
          <div className="theme-card h-48 animate-pulse bg-slate-100" />
        </div>
      );
    }

    if (detailError) {
      return (
        <div className="space-y-4">
          {renderDocumentHeader(selectedDoc)}
          <div
            role="alert"
            className="theme-alert-error rounded-2xl p-5 text-sm"
          >
            {detailError}
          </div>
        </div>
      );
    }

    const detail = selectedDetail;
    if (!detail || detail.id !== selectedDoc.id) return null;

    if (detail.file_type === "pdf") {
      return (
        <div className="space-y-6">
          {renderDocumentHeader(detail)}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <div className="min-w-0 space-y-6">
              <SummaryPanel documentId={detail.id} />
              <PdfViewerPanel
                document={detail}
                citationTarget={citationTarget}
                onClearCitation={() => setCitationTarget(null)}
              />
            </div>
            <ChatPanel
              documentId={detail.id}
              fileType="pdf"
              documentName={detail.filename}
              onSelectPage={handleSelectPageCitation}
            />
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        {renderDocumentHeader(detail)}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <div className="min-w-0 space-y-6">
            <MediaPlayer
              mediaUrl={detail.media_url}
              fileType={detail.file_type}
              filename={detail.filename}
              durationSeconds={detail.duration_seconds}
              seekRequest={seekRequest}
            />
            <TimestampSearch
              documentId={detail.id}
              onSeekTimestamp={seekTo}
            />
            <TranscriptPanel
              segments={detail.segments}
              onSeekTimestamp={seekTo}
            />
          </div>
          <div className="min-w-0 space-y-6">
            <SummaryPanel documentId={detail.id} />
            <ChatPanel
              documentId={detail.id}
              fileType={detail.file_type}
              documentName={detail.filename}
              onSeekTimestamp={seekTo}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Header
        health={health}
        healthLoading={healthLoading}
        healthError={healthError}
        documentCount={documents.length}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <div className="mx-auto flex w-full max-w-7xl flex-1">
        <DocumentSidebar
          documents={documents}
          selectedId={selectedId}
          loading={loadingDocs}
          deletingId={deletingId}
          deletedDocument={deletedNoticeTarget}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onSelect={handleSelectDocument}
          onDelete={requestDeleteDocument}
          onUploadComplete={handleUploadComplete}
        />

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {healthError && (
            <div
              role="alert"
              className="theme-alert-error mb-4 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
            >
              <span>Backend connection notice: {healthError}</span>
              <button
                type="button"
                onClick={() => loadHealthAndLibrary()}
                className="rounded-md bg-rose-100 px-2.5 py-1 font-medium text-rose-900 transition hover:bg-rose-200"
              >
                Retry Connection
              </button>
            </div>
          )}
          {renderWorkspace()}
        </main>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteDoc)}
        title="Delete file permanently?"
        description={
          pendingDeleteDoc
            ? `This will remove "${pendingDeleteDoc.filename}", its vector embeddings, summary, and conversation history.`
            : ""
        }
        confirmLabel="Delete File"
        busy={Boolean(deletingId)}
        onConfirm={() => void confirmDeleteDocument()}
        onCancel={() => setPendingDeleteDoc(null)}
      />
    </div>
  );
}

export default App;
