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
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-white">Transcript</h2>
          <p className="text-xs text-slate-400">
            Click any timestamp to jump directly in the player
          </p>
        </div>
        <span className="text-xs text-slate-400">
          {segments.length} segments
        </span>
      </div>

      {segments.length === 0 ? (
        <p className="text-sm text-slate-400">
          No transcript segments available.
        </p>
      ) : (
        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {segments.map((seg) => (
            <div
              key={seg.id}
              className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3"
            >
              <button
                type="button"
                onClick={() => onSeekTimestamp(seg.start_time)}
                className="shrink-0 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-xs text-indigo-300 hover:border-indigo-500/50 hover:bg-indigo-500/20"
              >
                {formatClock(seg.start_time)}
              </button>
              <p className="text-sm leading-relaxed text-slate-200">
                {seg.text}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
