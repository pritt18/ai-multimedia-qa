import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { fetchChatHistory, streamChatQuestion } from "../../api/chat";
import type { ChatMessage, FileType } from "../../types/api";
import { MessageBubble } from "./MessageBubble";

interface ChatPanelProps {
  documentId: string;
  fileType: FileType;
  documentName?: string;
  onSeekTimestamp?: (seconds: number) => void;
  onSelectPage?: (pageNumber: number, snippet: string) => void;
}

export function ChatPanel({
  documentId,
  fileType,
  documentName,
  onSeekTimestamp,
  onSelectPage,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedQuestion, setFailedQuestion] = useState<string | null>(null);

  const activeDocRef = useRef(documentId);
  const abortRef = useRef<AbortController | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    activeDocRef.current = documentId;
    abortRef.current?.abort();
    abortRef.current = null;

    const historyController = new AbortController();
    let active = true;

    setMessages([]);
    setQuestion("");
    setError(null);
    setFailedQuestion(null);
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

  useEffect(() => {
    if (listEndRef.current && typeof listEndRef.current.scrollIntoView === "function") {
      listEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, streaming]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const sendQuestion = async (rawText: string) => {
    const trimmed = rawText.trim();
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
    if (rawText === question) {
      setQuestion("");
    }
    setError(null);
    setFailedQuestion(null);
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
            setFailedQuestion(null);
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
            const safeMsg = msg || "Unable to generate a response.";
            setError(safeMsg);
            setFailedQuestion(trimmed);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiId && !m.content
                  ? { ...m, content: safeMsg }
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
        setFailedQuestion(trimmed);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiId && !m.content
              ? { ...m, content: msg }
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
      void sendQuestion(question);
    }
  };

  return (
    <section className="theme-card flex min-w-0 flex-col p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Conversational Q&amp;A
          </h2>
          <p className="text-xs text-slate-500">
            Answers are grounded strictly in the selected file with citations
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="sr-only" aria-live="polite">
            {streaming ? "Assistant is generating a response" : ""}
          </span>
          {streaming && (
            <button
              type="button"
              onClick={handleStop}
              className="min-h-[34px] rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
            >
              Stop
            </button>
          )}
        </div>
      </div>

      <div className="theme-inset theme-scroll mb-4 max-h-[30rem] min-h-[240px] flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
        {loadingHistory && (
          <div className="space-y-3" aria-label="Loading conversation history">
            <div className="h-12 w-2/3 animate-pulse rounded-xl bg-slate-200" />
            <div className="ml-auto h-10 w-1/2 animate-pulse rounded-xl bg-blue-100" />
          </div>
        )}

        {!loadingHistory && messages.length === 0 && (
          <div className="flex h-44 flex-col items-center justify-center px-4 text-center">
            <p className="text-sm font-medium text-slate-700">
              No messages yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Ask a question about this{" "}
              {fileType === "pdf"
                ? "document to receive Markdown answers with page citations."
                : "recording to receive Markdown answers with clickable timestamps."}
            </p>
          </div>
        )}

        {messages.map((msg, index) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            fileType={fileType}
            documentName={documentName}
            isStreaming={streaming && index === messages.length - 1}
            onSeekTimestamp={onSeekTimestamp}
            onSelectPage={onSelectPage}
          />
        ))}
        <div ref={listEndRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="theme-alert-error mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
        >
          <span className="min-w-0 flex-1">{error}</span>
          {failedQuestion && !streaming && (
            <button
              type="button"
              onClick={() => void sendQuestion(failedQuestion)}
              className="shrink-0 rounded-md bg-rose-100 px-2.5 py-1 font-medium text-rose-900 transition hover:bg-rose-200"
            >
              Retry
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:gap-2.5">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about this content..."
          aria-label="Ask a question"
          className="theme-input min-h-[42px] min-w-0 flex-1 px-3.5 py-2.5 text-sm"
        />
        <button
          type="button"
          disabled={streaming || !question.trim()}
          onClick={() => void sendQuestion(question)}
          className="theme-btn-primary min-h-[42px] rounded-xl px-5 py-2.5 text-sm"
        >
          {streaming ? "Streaming..." : "Ask"}
        </button>
      </div>
    </section>
  );
}
