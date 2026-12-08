import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { searchTimestamps } from "../../api/timestamps";
import type { TimestampMatch } from "../../types/api";
import { formatClock } from "../../utils/format";

interface TimestampSearchProps {
  documentId: string;
  onSeekTimestamp: (seconds: number) => void;
}

export function TimestampSearch({
  documentId,
  onSeekTimestamp,
}: TimestampSearchProps) {
  const [topic, setTopic] = useState("");
  const [results, setResults] = useState<TimestampMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeDocRef = useRef(documentId);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    activeDocRef.current = documentId;
    abortRef.current?.abort();
    abortRef.current = null;

    setTopic("");
    setResults([]);
    setLoading(false);
    setSearched(false);
    setError(null);

    return () => {
      abortRef.current?.abort();
    };
  }, [documentId]);

  const handleSearch = async () => {
    const trimmed = topic.trim();
    if (!trimmed || loading) return;

    const targetDocId = documentId;
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const res = await searchTimestamps(targetDocId, trimmed, 8, controller.signal);
      if (activeDocRef.current !== targetDocId) return;
      setResults(res.results);
      setSearched(true);
    } catch (err: unknown) {
      if (
        activeDocRef.current !== targetDocId ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      const msg =
        err instanceof Error ? err.message : "Failed to search timestamps.";
      setError(msg);
    } finally {
      if (activeDocRef.current === targetDocId) {
        setLoading(false);
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void handleSearch();
    }
  };

  return (
    <section className="theme-card min-w-0 p-4 sm:p-5">
      <div className="mb-3">
        <h2 className="text-base font-semibold text-slate-900">
          Topic Timestamp Search
        </h2>
        <p className="text-xs text-slate-500">
          Find specific topics in the recording and jump directly to them
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:gap-2.5">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search a topic or phrase..."
          aria-label="Search topic in media"
          className="theme-input min-w-0 flex-1 px-3.5 py-2.5 text-sm"
        />
        <button
          type="button"
          disabled={loading || !topic.trim()}
          onClick={() => void handleSearch()}
          className="theme-btn-primary rounded-xl px-4 py-2.5 text-sm"
        >
          {loading ? "Searching..." : "Search"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="theme-alert-error mt-3 px-3 py-2 text-xs"
        >
          {error}
        </div>
      )}

      {searched && !loading && !error && results.length === 0 && (
        <p className="mt-4 text-sm text-slate-500">
          No matching timestamps found for &ldquo;{topic}&rdquo;.
        </p>
      )}

      {results.length > 0 && (
        <div className="theme-scroll mt-4 max-h-72 space-y-2.5 overflow-y-auto">
          {results.map((match, idx) => (
            <div
              key={`${match.start_time}-${idx}`}
              className="theme-inset flex flex-wrap items-center justify-between gap-3 p-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-medium text-blue-700">
                    {formatClock(match.start_time)} –{" "}
                    {formatClock(match.end_time)}
                  </span>
                  <span>· Score {match.score.toFixed(2)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-700">{match.text}</p>
              </div>

              <button
                type="button"
                onClick={() => onSeekTimestamp(match.start_time)}
                className="theme-btn-soft px-3.5 py-1.5 text-xs"
              >
                Play
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
