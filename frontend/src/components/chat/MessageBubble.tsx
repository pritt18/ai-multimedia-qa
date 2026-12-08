import type { ChatMessage, Citation, FileType } from "../../types/api";
import { formatClock } from "../../utils/format";
import { CopyButton } from "../common/CopyButton";
import { MarkdownRenderer } from "../common/MarkdownRenderer";

interface MessageBubbleProps {
  message: ChatMessage;
  fileType: FileType;
  documentName?: string;
  isStreaming?: boolean;
  onSeekTimestamp?: (seconds: number) => void;
  onSelectPage?: (pageNumber: number, snippet: string) => void;
}

export function MessageBubble({
  message,
  fileType,
  documentName,
  isStreaming = false,
  onSeekTimestamp,
  onSelectPage,
}: MessageBubbleProps) {
  const isUser = message.role === "user";
  const showCopy = !isUser && !isStreaming && Boolean(message.content.trim());

  const buildTooltip = (citation: Citation) => {
    const prefix = documentName ? `${documentName}: ` : "";
    return `${prefix}${citation.snippet}`;
  };

  const renderCitationChip = (citation: Citation, idx: number) => {
    if (fileType !== "pdf" && citation.start_time !== null && onSeekTimestamp) {
      const startTime = citation.start_time;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onSeekTimestamp(startTime)}
          title={buildTooltip(citation)}
          aria-label={`Play from ${formatClock(startTime)}`}
          className="theme-btn-soft inline-flex min-h-[30px] items-center gap-1.5 px-2.5 py-1 text-xs"
        >
          <svg
            className="h-3.5 w-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M8 5.14v14l11-7-11-7Z" />
          </svg>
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
          title={buildTooltip(citation)}
          aria-label={`Jump to Page ${pageNumber}`}
          className="theme-btn-soft inline-flex min-h-[30px] items-center gap-1.5 px-2.5 py-1 text-xs"
        >
          <svg
            className="h-3.5 w-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"
            />
            <path strokeLinecap="round" strokeLinejoin="round" d="M14 3v5h5" />
          </svg>
          <span>Page {pageNumber}</span>
        </button>
      );
    }

    return null;
  };

  return (
    <article className={`flex min-w-0 ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`min-w-0 max-w-full sm:max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
          isUser
            ? "border border-blue-200 bg-blue-50 text-blue-950"
            : "border border-slate-200 bg-white text-slate-800 shadow-sm"
        }`}
      >
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <span
            className={`text-[11px] font-semibold uppercase tracking-wider ${
              isUser ? "text-blue-700" : "text-slate-500"
            }`}
          >
            {isUser ? "You" : "Assistant"}
          </span>

          {showCopy && (
            <CopyButton
              text={message.content}
              ariaLabel="Copy answer"
            />
          )}
        </div>

        {isUser ? (
          <p className="whitespace-pre-wrap break-words leading-relaxed">
            {message.content}
          </p>
        ) : message.content ? (
          <MarkdownRenderer content={message.content} />
        ) : isStreaming ? (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-blue-600" />
            <span>Thinking...</span>
          </div>
        ) : null}

        {!isUser && isStreaming && message.content && (
          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-blue-600">
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-blue-600" />
            <span>Streaming...</span>
          </div>
        )}

        {!isUser && message.citations.length > 0 && (
          <div className="mt-3 border-t border-slate-200 pt-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-medium uppercase tracking-wider">
                Sources
              </span>
              {documentName && (
                <span className="truncate text-slate-500" title={documentName}>
                  {documentName}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {message.citations.map((citation, idx) =>
                renderCitationChip(citation, idx)
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
