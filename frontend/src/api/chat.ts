import { API_BASE_URL, ApiError, apiFetch } from "./client";
import type {
  ChatHistoryResponse,
  ChatResponse,
  Citation,
} from "../types/api";

export function fetchChatHistory(
  documentId: string,
  signal?: AbortSignal
): Promise<ChatHistoryResponse> {
  return apiFetch<ChatHistoryResponse>(`/api/documents/${documentId}/chat`, {
    signal,
  });
}

export function sendChatQuestion(
  documentId: string,
  question: string,
  signal?: AbortSignal
): Promise<ChatResponse> {
  return apiFetch<ChatResponse>(`/api/documents/${documentId}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
    signal,
    timeoutMs: 60_000,
  });
}

export interface StreamDonePayload {
  message_id: string;
  answer: string;
  citations: Citation[];
  created_at: string;
}

export interface StreamHandlers {
  onToken: (token: string) => void;
  onDone: (payload: StreamDonePayload) => void;
  onError: (message: string) => void;
}

export async function streamChatQuestion(
  documentId: string,
  question: string,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE_URL}/api/documents/${documentId}/chat/stream`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
        signal,
      }
    );
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      "Unable to reach the server. Please check that the backend is running.",
      0
    );
  }

  if (!response.ok) {
    let detail = `Chat request failed with status ${response.status}`;
    try {
      const data = (await response.json()) as { detail?: string };
      if (data.detail) detail = data.detail;
    } catch {
      // Non-JSON error body
    }
    throw new ApiError(detail, response.status);
  }

  if (!response.body) {
    throw new ApiError("Streaming response body is unavailable.", 500);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedDone = false;

  const processBlock = (rawBlock: string) => {
    const lines = rawBlock.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      receivedDone = true;
      handlers.onError("Malformed stream event received from server.");
      return;
    }

    if (eventName === "token") {
      handlers.onToken(String(payload.content ?? ""));
    } else if (eventName === "done") {
      receivedDone = true;
      handlers.onDone(payload as unknown as StreamDonePayload);
    } else if (eventName === "error") {
      receivedDone = true;
      handlers.onError(String(payload.detail ?? "Streaming error."));
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        if (block.trim()) {
          processBlock(block);
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processBlock(buffer);
    }

    if (!receivedDone) {
      handlers.onError("Stream ended before completion.");
    }
  } finally {
    if (typeof reader.cancel === "function") {
      void reader.cancel().catch(() => {});
    }
  }
}
