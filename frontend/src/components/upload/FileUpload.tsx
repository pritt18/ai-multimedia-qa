import { useRef, useState, type ChangeEvent, type DragEvent } from "react";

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

interface FileUploadProps {
  onUploadComplete: (doc: DocumentItem) => void;
  compact?: boolean;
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

export function FileUpload({ onUploadComplete, compact = false }: FileUploadProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [lastFailedFile, setLastFailedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successText, setSuccessText] = useState<string | null>(null);

  const performUpload = async (fileToSend: File) => {
    const validationError = validateSelectedFile(fileToSend);
    if (validationError) {
      setError(validationError);
      setSuccessText(null);
      return;
    }

    setUploading(true);
    setProgress(0);
    setError(null);
    setSuccessText(null);

    try {
      const created = await uploadDocument(fileToSend, setProgress);
      setSelectedFile(null);
      setLastFailedFile(null);
      setSuccessText(`Uploaded "${created.filename}" — processing started.`);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      onUploadComplete(created);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setError(message);
      setLastFailedFile(fileToSend);
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSelectedFile(file);
    setLastFailedFile(null);
    setSuccessText(null);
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
            ? "border-indigo-400 bg-indigo-500/10"
            : "border-slate-700 bg-slate-900/60 hover:border-slate-600"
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
          <p className="text-sm font-medium text-slate-200">
            Drop a PDF, audio, or video file here
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Supports PDF, MP3, WAV, M4A, MP4, WEBM up to {MAX_SIZE_MB} MB
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <label
              htmlFor={compact ? "file-upload-sidebar" : "file-upload-main"}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Browse Files
            </label>

            {selectedFile && !error && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => void performUpload(selectedFile)}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {uploading ? `Uploading ${progress}%` : "Upload File"}
              </button>
            )}
          </div>

          {selectedFile && (
            <p className="mt-2 truncate text-xs text-slate-300">
              Selected: <span className="font-medium">{selectedFile.name}</span>{" "}
              ({formatFileSize(selectedFile.size)})
            </p>
          )}
        </div>
      </div>

      {uploading && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-slate-400">
            <span>Uploading file...</span>
            <span>{progress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-full bg-indigo-500 transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          <span>{error}</span>
          {lastFailedFile && !uploading && (
            <button
              type="button"
              onClick={() => void performUpload(lastFailedFile)}
              className="rounded bg-rose-500/20 px-2.5 py-1 font-medium text-rose-200 hover:bg-rose-500/30"
            >
              Retry Upload
            </button>
          )}
        </div>
      )}

      {successText && !error && (
        <p
          role="status"
          className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
        >
          {successText}
        </p>
      )}
    </div>
  );
}
