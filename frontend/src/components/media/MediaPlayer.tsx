import { useEffect, useRef } from "react";

import { resolveMediaUrl } from "../../api/documents";
import type { FileType, SeekRequest } from "../../types/api";
import { formatClock } from "../../utils/format";

interface MediaPlayerProps {
  mediaUrl: string | null;
  fileType: FileType;
  filename: string;
  durationSeconds: number | null;
  seekRequest: SeekRequest | null;
}

export function MediaPlayer({
  mediaUrl,
  fileType,
  filename,
  durationSeconds,
  seekRequest,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const fullUrl = resolveMediaUrl(mediaUrl);

  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !fullUrl || !seekRequest) return undefined;

    const targetTime = seekRequest.time;

    const seekAndPlay = () => {
      try {
        el.currentTime = targetTime;
        const playResult = el.play();
        if (playResult && typeof playResult.catch === "function") {
          void playResult.catch(() => {});
        }
      } catch {
        // Ignore browser autoplay restrictions
      }
    };

    if (el.readyState >= 1) {
      seekAndPlay();
      return undefined;
    }

    el.addEventListener("loadedmetadata", seekAndPlay, { once: true });
    return () => {
      el.removeEventListener("loadedmetadata", seekAndPlay);
    };
  }, [seekRequest, fullUrl]);

  if (!fullUrl || fileType === "pdf") {
    return null;
  }

  return (
    <section className="theme-card min-w-0 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Media Player</h2>
          <p className="truncate text-xs text-slate-500" title={filename}>
            {filename}
            {durationSeconds ? ` · ${formatClock(durationSeconds)}` : ""}
          </p>
        </div>

        {seekRequest && (
          <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
            Jumped to {formatClock(seekRequest.time)}
          </span>
        )}
      </div>

      {fileType === "audio" ? (
        <audio
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={fullUrl}
          controls
          preload="metadata"
          aria-label={`Audio player for ${filename}`}
          className="w-full"
        />
      ) : (
        <video
          ref={(el) => {
            mediaRef.current = el;
          }}
          src={fullUrl}
          controls
          preload="metadata"
          aria-label={`Video player for ${filename}`}
          className="max-h-[420px] w-full rounded-xl bg-slate-900"
        />
      )}
    </section>
  );
}
