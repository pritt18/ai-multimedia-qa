import { API_BASE_URL, ApiError, apiFetch } from "./client";
import type {
  DocumentDetail,
  DocumentItem,
  DocumentListResponse,
  DocumentStatusResponse,
} from "../types/api";

const UPLOAD_TIMEOUT_MS = 120_000;

export function resolveMediaUrl(mediaUrl: string | null): string {
  if (!mediaUrl) return "";
  if (mediaUrl.startsWith("http://") || mediaUrl.startsWith("https://")) {
    return mediaUrl;
  }
  return `${API_BASE_URL}${mediaUrl}`;
}

export function uploadDocument(
  file: File,
  onProgress?: (percent: number) => void
): Promise<DocumentItem> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE_URL}/api/documents/upload`);
    xhr.timeout = UPLOAD_TIMEOUT_MS;

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
          onProgress(pct);
        }
      };
    }

    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        if (!parsed || typeof parsed !== "object") {
          reject(new ApiError("Malformed upload response from server.", xhr.status));
          return;
        }
        onProgress?.(100);
        resolve(parsed as DocumentItem);
        return;
      }

      const detail =
        (parsed as { detail?: string } | null)?.detail ||
        `Upload failed with status ${xhr.status}`;
      reject(new ApiError(detail, xhr.status));
    };

    xhr.onerror = () => {
      reject(new ApiError("Network error while uploading file.", 0));
    };

    xhr.ontimeout = () => {
      reject(new ApiError("Upload timed out. Please try again.", 408));
    };

    xhr.onabort = () => {
      reject(new ApiError("Upload was cancelled.", 0));
    };

    xhr.send(formData);
  });
}

export function listDocuments(signal?: AbortSignal): Promise<DocumentListResponse> {
  return apiFetch<DocumentListResponse>("/api/documents", { signal });
}

export function getDocument(
  documentId: string,
  signal?: AbortSignal
): Promise<DocumentDetail> {
  return apiFetch<DocumentDetail>(`/api/documents/${documentId}`, { signal });
}

export function getDocumentStatus(
  documentId: string,
  signal?: AbortSignal
): Promise<DocumentStatusResponse> {
  return apiFetch<DocumentStatusResponse>(`/api/documents/${documentId}/status`, {
    signal,
  });
}

export function deleteDocument(documentId: string): Promise<void> {
  return apiFetch<void>(`/api/documents/${documentId}`, {
    method: "DELETE",
  });
}
