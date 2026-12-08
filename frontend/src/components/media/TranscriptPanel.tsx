import type { TranscriptSegment } from "../../types/api";
import { formatClock } from "../../utils/format";

interface TranscriptPanelProps {
  segments: TranscriptSegment[];
  onSeekTimestamp: (seconds: number) => void;
}

export function TranscriptPanel({
  segments,
  onSeekTimestamp,
}: TranscriptPanelProps) {
  return (
    <section className="theme-card min-w-0 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Transcript</h2>
          <p className="text-xs text-slate-500">
            Click any timestamp to jump directly in the player
          </p>
        </div>
        <span className="text-xs text-slate-500">
          {segments.length} segments
        </span>
      </div>

      {segments.length === 0 ? (
        <p className="text-sm text-slate-500">
          No transcript segments available.
        </p>
      ) : (
        <div className="theme-scroll max-h-64 space-y-2 overflow-y-auto pr-1">
          {segments.map((seg) => (
            <div
              key={seg.id}
              className="theme-inset flex items-start gap-3 p-3"
            >
              <button
                type="button"
                onClick={() => onSeekTimestamp(seg.start_time)}
                className="theme-btn-soft shrink-0 rounded-md px-2 py-1 font-mono text-xs"
              >
                {formatClock(seg.start_time)}
              </button>
              <p className="text-sm leading-relaxed text-slate-700">
                {seg.text}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
