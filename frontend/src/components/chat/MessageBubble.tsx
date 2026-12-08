import type { ChatMessage, Citation, FileType } from "../../types/api";
import { formatClock } from "../../utils/format";

interface MessageBubbleProps {
  message: ChatMessage;
  fileType: FileType;
  isStreaming?: boolean;
  onSeekTimestamp?: (seconds: number) => void;
  onSelectPage?: (pageNumber: number, snippet: string) => void;
}

export function MessageBubble({
  message,
  fileType,
  isStreaming = false,
  onSeekTimestamp,
  onSelectPage,
}: MessageBubbleProps) {
  const isUser = message.role === "user";

  const renderCitationChip = (citation: Citation, idx: number) => {
    if (fileType !== "pdf" && citation.start_time !== null && onSeekTimestamp) {
      const startTime = citation.start_time;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onSeekTimestamp(startTime)}
          title={citation.snippet}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
        >
          <span>Play {formatClock(startTime)}</span>
        </button>
      );
    }

    if (fileType === "pdf" && citation.page_number !== null && onSelectPage) {
      const pageNumber = citation.page_number;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onSelectPage(pageNumber, citation.snippet)}
          title={citation.snippet}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/15 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/25"
        >
          <span>Page {pageNumber}</span>
        </button>
      );
    }

    return null;
  };

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
          isUser
            ? "bg-indigo-600 text-white"
            : "border border-slate-800 bg-slate-900 text-slate-100"
        }`}
      >
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider opacity-75">
          {isUser ? "You" : "Assistant"}
        </p>

        <p className="whitespace-pre-line leading-relaxed">
          {message.content || (isStreaming ? "Thinking..." : "")}
        </p>

        {!isUser && message.citations.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-800 pt-2.5">
            {message.citations.map((citation, idx) =>
              renderCitationChip(citation, idx)
            )}
          </div>
        )}
      </div>
    </div>
  );
}
