import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";

import { uploadDocument } from "../../api/documents";
import type { DocumentItem } from "../../types/api";
import { formatFileSize } from "../../utils/format";

const ACCEPTED_EXTENSIONS = ["pdf", "mp3", "wav", "m4a", "mp4", "webm"];
const EXTENSION_MIME_MAP: Record<string, string[]> = {
  pdf: ["application/pdf"],
  mp3: ["audio/mpeg", "audio/mp3"],
  wav: ["audio/wav", "audio/x-wav", "audio/wave"],
  m4a: ["audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac"],
  mp4: ["video/mp4"],
  webm: ["video/webm", "audio/webm"],
};

const MAX_SIZE_MB = Number(import.meta.env.VITE_MAX_FILE_SIZE_MB || 100);

export interface DeletedDocumentSignal {
  id: string;
  nonce: number;
}

interface FileUploadProps {
  onUploadComplete: (doc: DocumentItem) => void;
  compact?: boolean;
  documents?: DocumentItem[];
  deletedDocument?: DeletedDocumentSignal | null;
}

export function validateSelectedFile(file: File): string | null {
  if (!file.name.includes(".")) {
    return "File must have a supported extension (.pdf, .mp3, .wav, .m4a, .mp4, .webm).";
  }

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ACCEPTED_EXTENSIONS.includes(ext)) {
    return `Unsupported file type ".${ext}". Upload PDF, MP3, WAV, M4A, MP4, or WEBM.`;
  }

  if (file.size === 0) {
    return "Selected file is empty.";
  }

  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    return `File exceeds the ${MAX_SIZE_MB} MB size limit.`;
  }

  const allowedMimes = EXTENSION_MIME_MAP[ext];
  if (file.type && !allowedMimes.includes(file.type.toLowerCase())) {
    return `Unexpected file MIME type "${file.type}" for .${ext}.`;
  }

  return null;
}

export function FileUpload({
  onUploadComplete,
  compact = false,
  documents,
  deletedDocument,
}: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const uploadSeqRef = useRef(0);
  const seenNoticeDocRef = useRef(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [lastFailedFile, setLastFailedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<{
    documentId: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!successNotice) {
      seenNoticeDocRef.current = false;
      return;
    }

    if (deletedDocument && deletedDocument.id === successNotice.documentId) {
      setSuccessNotice(null);
      return;
    }

    if (!documents) return;

    const matchingDoc = documents.find(
      (doc) => doc.id === successNotice.documentId
    );
    if (matchingDoc) {
      seenNoticeDocRef.current = true;
      if (matchingDoc.status === "failed") {
        setSuccessNotice(null);
      }
    } else if (seenNoticeDocRef.current) {
      setSuccessNotice(null);
    }
  }, [deletedDocument, documents, successNotice]);

  const performUpload = async (fileToSend: File) => {
    const validationError = validateSelectedFile(fileToSend);
    if (validationError) {
      setError(validationError);
      seenNoticeDocRef.current = false;
      setSuccessNotice(null);
      return;
    }

    const seq = ++uploadSeqRef.current;
    seenNoticeDocRef.current = false;
    setUploading(true);
    setProgress(0);
    setError(null);
    setSuccessNotice(null);

    try {
      const created = await uploadDocument(fileToSend, (pct) => {
        if (uploadSeqRef.current === seq) {
          setProgress(pct);
        }
      });
      onUploadComplete(created);
      if (uploadSeqRef.current !== seq) return;
      setSelectedFile(null);
      setLastFailedFile(null);
      seenNoticeDocRef.current = false;
      setSuccessNotice({
        documentId: created.id,
        text: `Uploaded "${created.filename}" — processing started.`,
      });
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    } catch (err: unknown) {
      if (uploadSeqRef.current !== seq) return;
      const message = err instanceof Error ? err.message : "Upload failed.";
      setError(message);
      setLastFailedFile(fileToSend);
    } finally {
      if (uploadSeqRef.current === seq) {
        setUploading(false);
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setLastFailedFile(null);
    seenNoticeDocRef.current = false;
    setSuccessNotice(null);
    if (file) {
      const err = validateSelectedFile(file);
      setError(err);
    } else {
      setError(null);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setLastFailedFile(null);
    seenNoticeDocRef.current = false;
    setSuccessNotice(null);
    const err = validateSelectedFile(file);
    setError(err);
    if (!err && !uploading) {
      void performUpload(file);
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed transition ${
          compact ? "p-4" : "p-6"
        } ${
          isDragging
            ? "border-blue-500 bg-blue-100/70"
            : "border-blue-200 bg-blue-50/70 hover:border-blue-300 hover:bg-blue-50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          aria-label="Choose document or media file"
          accept=".pdf,.mp3,.wav,.m4a,.mp4,.webm"
          onChange={handleFileChange}
          className="sr-only"
          id={compact ? "file-upload-sidebar" : "file-upload-main"}
        />

        <div className="flex flex-col items-center text-center">
          <p className="text-sm font-medium text-slate-900">
            Drop a PDF, audio, or video file here
          </p>
          <p className="mt-1 text-xs text-slate-600">
            Supports PDF, MP3, WAV, M4A, MP4, WEBM up to {MAX_SIZE_MB} MB
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <label
              htmlFor={compact ? "file-upload-sidebar" : "file-upload-main"}
              className="theme-btn-secondary cursor-pointer px-3.5 py-1.5 text-xs shadow-sm"
            >
              Browse Files
            </label>

            {selectedFile && !error && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => void performUpload(selectedFile)}
                className="theme-btn-primary px-4 py-1.5 text-xs"
              >
                {uploading ? `Uploading ${progress}%` : "Upload File"}
              </button>
            )}
          </div>

          {selectedFile && (
            <p className="mt-2 max-w-full truncate text-xs text-slate-700">
              Selected: <span className="font-medium text-slate-900">{selectedFile.name}</span>{" "}
              ({formatFileSize(selectedFile.size)})
            </p>
          )}
        </div>
      </div>

      {uploading && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-slate-600">
            <span>Uploading file...</span>
            <span>{progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-full bg-blue-600 transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="theme-alert-error flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
        >
          <span>{error}</span>
          {lastFailedFile && !uploading && (
            <button
              type="button"
              onClick={() => void performUpload(lastFailedFile)}
              className="rounded-md bg-rose-100 px-2.5 py-1 font-medium text-rose-900 transition hover:bg-rose-200"
            >
              Retry Upload
            </button>
          )}
        </div>
      )}

      {successNotice && !error && (
        <p
          role="status"
          className="theme-alert-success px-3 py-2 text-xs"
        >
          {successNotice.text}
        </p>
      )}
    </div>
  );
}
