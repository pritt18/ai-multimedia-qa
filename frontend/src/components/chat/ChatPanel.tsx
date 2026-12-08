import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { fetchChatHistory, streamChatQuestion } from "../../api/chat";
import type { ChatMessage, FileType } from "../../types/api";
import { MessageBubble } from "./MessageBubble";

interface ChatPanelProps {
  documentId: string;
  fileType: FileType;
  onSeekTimestamp?: (seconds: number) => void;
  onSelectPage?: (pageNumber: number, snippet: string) => void;
}

export function ChatPanel({
  documentId,
  fileType,
  onSeekTimestamp,
  onSelectPage,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeDocRef = useRef(documentId);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    activeDocRef.current = documentId;
    abortRef.current?.abort();
    abortRef.current = null;

    const historyController = new AbortController();
    let active = true;

    setMessages([]);
    setQuestion("");
    setError(null);
    setStreaming(false);
    setLoadingHistory(true);

    fetchChatHistory(documentId, historyController.signal)
      .then((res) => {
        if (active && activeDocRef.current === documentId) {
          setMessages((prev) => (prev.length === 0 ? res.items : prev));
        }
      })
      .catch((err: unknown) => {
        if (
          active &&
          activeDocRef.current === documentId &&
          !(err instanceof DOMException && err.name === "AbortError")
        ) {
          const msg =
            err instanceof Error ? err.message : "Failed to load chat history.";
          setError(msg);
        }
      })
      .finally(() => {
        if (active && activeDocRef.current === documentId) {
          setLoadingHistory(false);
        }
      });

    return () => {
      active = false;
      historyController.abort();
      abortRef.current?.abort();
    };
  }, [documentId]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleSend = async () => {
    const trimmed = question.trim();
    if (!trimmed || streaming) return;

    const targetDocId = documentId;
    const userId = `temp-user-${Date.now()}`;
    const aiId = `temp-ai-${Date.now()}`;
    const nowIso = new Date().toISOString();

    const userMsg: ChatMessage = {
      id: userId,
      role: "user",
      content: trimmed,
      citations: [],
      created_at: nowIso,
    };
    const pendingAiMsg: ChatMessage = {
      id: aiId,
      role: "assistant",
      content: "",
      citations: [],
      created_at: nowIso,
    };

    setMessages((prev) => [...prev, userMsg, pendingAiMsg]);
    setQuestion("");
    setError(null);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChatQuestion(
        targetDocId,
        trimmed,
        {
          onToken: (token) => {
            if (activeDocRef.current !== targetDocId) return;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId ? { ...m, content: m.content + token } : m
              )
            );
          },
          onDone: (payload) => {
            if (activeDocRef.current !== targetDocId) return;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId
                  ? {
                      id: payload.message_id,
                      role: "assistant",
                      content: payload.answer || m.content,
                      citations: payload.citations,
                      created_at: payload.created_at,
                    }
                  : m
              )
            );
          },
          onError: (msg) => {
            if (activeDocRef.current !== targetDocId) return;
            setError(msg);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId && !m.content
                  ? { ...m, content: "Unable to generate a response." }
                  : m
              )
            );
          },
        },
        controller.signal
      );
    } catch (err: unknown) {
      if (activeDocRef.current !== targetDocId) return;
      if (err instanceof DOMException && err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId && !m.content
              ? { ...m, content: "(Response stopped.)" }
              : m
          )
        );
      } else {
        const msg = err instanceof Error ? err.message : "Chat request failed.";
        setError(msg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId && !m.content
              ? { ...m, content: "Error generating response." }
              : m
          )
        );
      }
    } finally {
      if (activeDocRef.current === targetDocId) {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        setStreaming(false);
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  return (
    <section className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Conversational Q&amp;A
          </h2>
          <p className="text-xs text-slate-400">
            Answers are grounded strictly in the selected file with citations
          </p>
        </div>

        {streaming && (
          <button
            type="button"
            onClick={handleStop}
            className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/25"
          >
            Stop
          </button>
        )}
      </div>

      <div className="mb-4 max-h-96 min-h-[220px] flex-1 space-y-3 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        {loadingHistory && (
          <p className="text-xs text-slate-400">Loading conversation history...</p>
        )}

        {!loadingHistory && messages.length === 0 && (
          <p className="text-sm text-slate-400">
            Ask a question about this{" "}
            {fileType === "pdf" ? "document" : "recording"} to begin.
          </p>
        )}

        {messages.map((msg, index) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            fileType={fileType}
            isStreaming={streaming && index === messages.length - 1}
            onSeekTimestamp={onSeekTimestamp}
            onSelectPage={onSelectPage}
          />
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
        >
          {error}
        </div>
      )}

      <div className="flex gap-2.5">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about this content..."
          aria-label="Ask a question"
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="button"
          disabled={streaming || !question.trim()}
          onClick={() => void handleSend()}
          className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {streaming ? "Streaming..." : "Ask"}
        </button>
      </div>
    </section>
  );
}
