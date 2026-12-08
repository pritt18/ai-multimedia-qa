import { useCallback, useEffect, useRef, useState } from "react";

import { fetchHealth } from "./api/client";
import { deleteDocument, getDocument, listDocuments } from "./api/documents";
import { ChatPanel } from "./components/chat/ChatPanel";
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
import { FileUpload } from "./components/upload/FileUpload";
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

  const handleDeleteDocument = async (documentId: string) => {
    setDeletingId(documentId);
    try {
      await deleteDocument(documentId);
      setDocuments((prev) => prev.filter((d) => d.id !== documentId));
      if (activeSelectedIdRef.current === documentId) {
        setSelectedId(null);
        setSelectedDetail(null);
      }
    } catch (err: unknown) {
      setDetailError(
        err instanceof Error ? err.message : "Failed to delete document."
      );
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
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="truncate text-lg font-semibold text-white">
            {doc.filename}
          </h2>
          <StatusBadge
            label={doc.status}
            tone={toneForDocumentStatus(doc.status)}
          />
        </div>
        <p className="mt-1 text-xs text-slate-400">
          {doc.file_type.toUpperCase()} · {formatFileSize(doc.file_size)}
          {doc.page_count ? ` · ${doc.page_count} pages` : ""}
          {doc.duration_seconds ? ` · ${formatClock(doc.duration_seconds)}` : ""}
        </p>
      </div>

      <button
        type="button"
        disabled={deletingId === doc.id}
        onClick={() => void handleDeleteDocument(doc.id)}
        className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-50"
      >
        {deletingId === doc.id ? "Deleting..." : "Delete File"}
      </button>
    </div>
  );

  const renderWorkspace = () => {
    if (!selectedDoc) {
      return (
        <div className="mx-auto max-w-2xl space-y-6 py-6">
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
            className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6"
          >
            <p className="text-sm font-semibold text-amber-200">
              Processing &ldquo;{selectedDoc.filename}&rdquo;...
            </p>
            <p className="mt-1 text-xs text-amber-300/80">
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
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6"
          >
            <p className="text-sm font-semibold text-rose-200">
              Processing failed for &ldquo;{selectedDoc.filename}&rdquo;
            </p>
            <p className="mt-1 text-xs text-rose-300">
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
        <div className="space-y-4">
          {renderDocumentHeader(selectedDoc)}
          <div className="h-48 animate-pulse rounded-2xl bg-slate-900" />
        </div>
      );
    }

    if (detailError) {
      return (
        <div className="space-y-4">
          {renderDocumentHeader(selectedDoc)}
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-300"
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
            <div className="space-y-6">
              <SummaryPanel documentId={detail.id} />
              <PdfViewerPanel
                document={detail}
                citationTarget={citationTarget}
              />
            </div>
            <ChatPanel
              documentId={detail.id}
              fileType="pdf"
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
          <div className="space-y-6">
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
          <div className="space-y-6">
            <SummaryPanel documentId={detail.id} />
            <ChatPanel
              documentId={detail.id}
              fileType={detail.file_type}
              onSeekTimestamp={seekTo}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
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
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onSelect={handleSelectDocument}
          onDelete={(id) => void handleDeleteDocument(id)}
          onUploadComplete={handleUploadComplete}
        />

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          {healthError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300"
            >
              <span>Backend connection notice: {healthError}</span>
              <button
                type="button"
                onClick={() => loadHealthAndLibrary()}
                className="rounded bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 hover:bg-rose-500/30"
              >
                Retry Connection
              </button>
            </div>
          )}
          {renderWorkspace()}
        </main>
      </div>
    </div>
  );
}

export default App;
