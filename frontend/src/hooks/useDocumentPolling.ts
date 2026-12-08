import { useEffect, useRef } from "react";

import { getDocumentStatus } from "../api/documents";
import type { DocumentStatus, DocumentStatusResponse } from "../types/api";

interface UseDocumentPollingOptions {
  documentId: string | null;
  status: DocumentStatus | null;
  intervalMs?: number;
  onUpdate: (statusRes: DocumentStatusResponse) => void;
}

export function useDocumentPolling({
  documentId,
  status,
  intervalMs = 1500,
  onUpdate,
}: UseDocumentPollingOptions) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!documentId || (status !== "pending" && status !== "processing")) {
      return undefined;
    }

    let cancelled = false;
    let timerId: number | undefined;
    let activeController: AbortController | null = null;

    const pollOnce = async () => {
      if (cancelled) return;
      activeController = new AbortController();
      try {
        const res = await getDocumentStatus(documentId, activeController.signal);
        if (cancelled) return;
        onUpdateRef.current(res);
        if (res.status === "pending" || res.status === "processing") {
          timerId = window.setTimeout(() => void pollOnce(), intervalMs);
        }
      } catch {
        if (!cancelled) {
          timerId = window.setTimeout(() => void pollOnce(), intervalMs);
        }
      }
    };

    timerId = window.setTimeout(() => void pollOnce(), intervalMs);

    return () => {
      cancelled = true;
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      activeController?.abort();
    };
  }, [documentId, status, intervalMs]);
}
