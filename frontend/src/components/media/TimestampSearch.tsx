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
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="mb-3">
        <h2 className="text-base font-semibold text-white">
          Topic Timestamp Search
        </h2>
        <p className="text-xs text-slate-400">
          Find specific topics in the recording and jump directly to them
        </p>
      </div>

      <div className="flex gap-2.5">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search a topic or phrase..."
          aria-label="Search topic in media"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="button"
          disabled={loading || !topic.trim()}
          onClick={() => void handleSearch()}
          className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Searching..." : "Search"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          {error}
        </div>
      )}

      {searched && !loading && !error && results.length === 0 && (
        <p className="mt-4 text-sm text-slate-400">
          No matching timestamps found for &ldquo;{topic}&rdquo;.
        </p>
      )}

      {results.length > 0 && (
        <div className="mt-4 max-h-72 space-y-2.5 overflow-y-auto">
          {results.map((match, idx) => (
            <div
              key={`${match.start_time}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono font-medium text-emerald-300">
                    {formatClock(match.start_time)} –{" "}
                    {formatClock(match.end_time)}
                  </span>
                  <span>· Score {match.score.toFixed(2)}</span>
                </div>
                <p className="mt-1 text-sm text-slate-200">{match.text}</p>
              </div>

              <button
                type="button"
                onClick={() => onSeekTimestamp(match.start_time)}
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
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
