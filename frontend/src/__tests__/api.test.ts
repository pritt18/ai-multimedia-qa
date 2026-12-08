import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchChatHistory,
  sendChatQuestion,
  streamChatQuestion,
} from "../api/chat";
import { ApiError, apiFetch, fetchHealth, resolveApiBaseUrl } from "../api/client";
import {
  deleteDocument,
  getDocument,
  getDocumentStatus,
  listDocuments,
  resolveMediaUrl,
  uploadDocument,
} from "../api/documents";
import { generateSummary } from "../api/summary";
import { searchTimestamps } from "../api/timestamps";
import { formatClock, formatFileSize } from "../utils/format";

describe("format utilities", () => {
  it("formats clock times and file sizes cleanly", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(3661)).toBe("1:01:01");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});

describe("API modules", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles apiFetch success, 204, and JSON/non-JSON errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ status: "ok" }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ detail: "DB down" }), { status: 503 })
        )
        .mockResolvedValueOnce(new Response("Gateway Error", { status: 502 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              status: "degraded",
              app_name: "Multimodal AI Knowledge Assistant",
              environment: "development",
              database: "error",
              vector_store: "ok",
            }),
            { status: 503 }
          )
        )
    );

    expect((await fetchHealth()).status).toBe("ok");
    expect(await deleteDocument("doc-1")).toBeUndefined();
    await expect(apiFetch("/api/documents")).rejects.toMatchObject({
      status: 503,
      message: "DB down",
    });
    await expect(apiFetch("/api/documents")).rejects.toBeInstanceOf(ApiError);
    const degraded = await fetchHealth();
    expect(degraded.status).toBe("degraded");
    expect(degraded.database).toBe("error");
    expect(degraded.vector_store).toBe("ok");
  });

  it("resolves API base URL safely across dev and production environments", () => {
    expect(resolveApiBaseUrl("https://api.example.com/", true)).toBe(
      "https://api.example.com"
    );
    expect(resolveApiBaseUrl(undefined, true)).toBe("");
    expect(resolveApiBaseUrl("", false)).toBe("http://localhost:8000");
  });

  it("resolves media URLs and calls document, summary, chat, and timestamp endpoints", async () => {
    expect(resolveMediaUrl(null)).toBe("");
    expect(resolveMediaUrl("https://cdn.example.com/a.mp4")).toBe(
      "https://cdn.example.com/a.mp4"
    );
    expect(resolveMediaUrl("/api/media/1")).toContain("/api/media/1");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      )
    );

    await listDocuments();
    await getDocument("doc-1");
    await getDocumentStatus("doc-1");
    await generateSummary("doc-1", true);
    await fetchChatHistory("doc-1");
    await sendChatQuestion("doc-1", "Question?");
    await searchTimestamps("doc-1", "Topic");
    expect(fetch).toHaveBeenCalledTimes(7);
  });

  it("uploads file via XMLHttpRequest with progress, server error, and network error", async () => {
    class MockXHR {
      status = 202;
      responseText = JSON.stringify({ id: "doc-1", filename: "notes.pdf" });
      upload: { onprogress?: (e: ProgressEvent) => void } = {};
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      open() {}
      send() {
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 50,
          total: 100,
        } as ProgressEvent);
        this.onload?.();
      }
    }

    vi.stubGlobal("XMLHttpRequest", MockXHR);
    const progressValues: number[] = [];
    const uploaded = await uploadDocument(
      new File(["abc"], "notes.pdf", { type: "application/pdf" }),
      (pct) => progressValues.push(pct)
    );
    expect(uploaded.id).toBe("doc-1");
    expect(progressValues).toEqual([50, 100]);

    class ErrorXHR extends MockXHR {
      status = 400;
      responseText = JSON.stringify({ detail: "Bad PDF" });
    }
    vi.stubGlobal("XMLHttpRequest", ErrorXHR);
    await expect(
      uploadDocument(new File(["x"], "bad.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ status: 400, message: "Bad PDF" });

    class NetworkXHR extends MockXHR {
      send() {
        this.onerror?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", NetworkXHR);
    await expect(
      uploadDocument(new File(["x"], "bad.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ message: "Network error while uploading file." });
  });

  it("parses SSE token, done, and error events and handles failure cases", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      encoder.encode('event: token\ndata: {"content":"Hello "}\n\n'),
      encoder.encode(
        'event: done\ndata: {"message_id":"m1","answer":"Hello world","citations":[],"created_at":"2026-01-01T00:00:00Z"}\n\n'
      ),
    ];
    let idx = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: () =>
              Promise.resolve(
                idx < chunks.length
                  ? { value: chunks[idx++], done: false }
                  : { value: undefined, done: true }
              ),
          }),
        },
      })
    );

    const tokens: string[] = [];
    let doneAnswer = "";
    await streamChatQuestion("doc-1", "Hi", {
      onToken: (t) => tokens.push(t),
      onDone: (d) => {
        doneAnswer = d.answer;
      },
      onError: () => {},
    });
    expect(tokens).toEqual(["Hello "]);
    expect(doneAnswer).toBe("Hello world");

    // SSE error event + incomplete stream
    const errChunk = encoder.encode(
      'event: error\ndata: {"detail":"Provider failed"}\n\n'
    );
    let errSent = false;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: () => {
              if (!errSent) {
                errSent = true;
                return Promise.resolve({ value: errChunk, done: false });
              }
              return Promise.resolve({ value: undefined, done: true });
            },
          }),
        },
      })
    );
    const errors: string[] = [];
    await streamChatQuestion("doc-1", "Hi", {
      onToken: () => {},
      onDone: () => {},
      onError: (msg) => errors.push(msg),
    });
    expect(errors).toEqual(["Provider failed"]);

    // Non-ok HTTP response
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Not ready" }), { status: 409 })
      )
    );
    await expect(
      streamChatQuestion("doc-1", "Hi", {
        onToken: () => {},
        onDone: () => {},
        onError: () => {},
      })
    ).rejects.toMatchObject({ status: 409, message: "Not ready" });

    // Split chunk boundary + malformed JSON SSE event + premature termination
    const splitA = encoder.encode('event: token\ndata: {"content":');
    const splitB = encoder.encode('"Split "}\n\nevent: token\ndata: {bad-json}\n\n');
    let sIdx = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        body: {
          getReader: () => ({
            read: () =>
              Promise.resolve(
                sIdx === 0
                  ? (sIdx++, { value: splitA, done: false })
                  : sIdx === 1
                  ? (sIdx++, { value: splitB, done: false })
                  : { value: undefined, done: true }
              ),
          }),
        },
      })
    );
    const splitTokens: string[] = [];
    const malformedErrors: string[] = [];
    await streamChatQuestion("doc-1", "Split?", {
      onToken: (t) => splitTokens.push(t),
      onDone: () => {},
      onError: (msg) => malformedErrors.push(msg),
    });
    expect(splitTokens).toEqual(["Split "]);
    expect(malformedErrors).toEqual(["Malformed stream event received from server."]);

    // Network unreachable on apiFetch
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"))
    );
    await expect(apiFetch("/api/health")).rejects.toMatchObject({
      status: 0,
      message: "Unable to reach the server. Please check that the backend is running.",
    });

    // Timeout and abort in XHR upload
    class TimeoutXHR {
      status = 0;
      responseText = "";
      upload = {};
      ontimeout: (() => void) | null = null;
      open() {}
      send() {
        this.ontimeout?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", TimeoutXHR);
    await expect(
      uploadDocument(new File(["x"], "a.pdf", { type: "application/pdf" }))
    ).rejects.toMatchObject({ status: 408 });
  });
});
