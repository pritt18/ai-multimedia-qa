import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as chatApi from "../api/chat";
import * as docsApi from "../api/documents";
import * as summaryApi from "../api/summary";
import * as tsApi from "../api/timestamps";
import { ChatPanel } from "../components/chat/ChatPanel";
import { MediaPlayer } from "../components/media/MediaPlayer";
import { TimestampSearch } from "../components/media/TimestampSearch";
import { TranscriptPanel } from "../components/media/TranscriptPanel";
import { PdfViewerPanel } from "../components/pdf/PdfViewerPanel";
import { SummaryPanel } from "../components/summary/SummaryPanel";
import { FileUpload, validateSelectedFile } from "../components/upload/FileUpload";
import type { DocumentDetail } from "../types/api";

describe("FileUpload validation and interactions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates extensions, empty files, oversized files, and MIME types", () => {
    expect(
      validateSelectedFile(new File(["x"], "noext", { type: "application/pdf" }))
    ).toMatch(/extension/i);
    expect(
      validateSelectedFile(new File(["x"], "bad.exe", { type: "application/octet-stream" }))
    ).toMatch(/Unsupported/i);
    expect(
      validateSelectedFile(new File([], "empty.pdf", { type: "application/pdf" }))
    ).toMatch(/empty/i);
    expect(
      validateSelectedFile(new File(["x"], "wrong.pdf", { type: "text/plain" }))
    ).toMatch(/MIME/i);

    const bigFile = {
      name: "huge.mp4",
      size: 200 * 1024 * 1024,
      type: "video/mp4",
    } as File;
    expect(validateSelectedFile(bigFile)).toMatch(/size limit/i);

    expect(
      validateSelectedFile(new File(["pdf"], "ok.pdf", { type: "application/pdf" }))
    ).toBeNull();
  });

  it("handles drag-and-drop upload and retry after failure", async () => {
    const onUploadComplete = vi.fn();
    const uploadSpy = vi
      .spyOn(docsApi, "uploadDocument")
      .mockRejectedValueOnce(new Error("Server busy"))
      .mockResolvedValueOnce({
        id: "doc-1",
        filename: "slides.pdf",
        file_type: "pdf",
        mime_type: "application/pdf",
        file_size: 100,
        status: "pending",
        error_message: null,
        page_count: null,
        duration_seconds: null,
        segment_count: 0,
        media_url: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      });

    render(<FileUpload onUploadComplete={onUploadComplete} />);

    const file = new File(["%PDF-1.4"], "slides.pdf", {
      type: "application/pdf",
    });
    const dropText = screen.getByText(/Drop a PDF, audio, or video file here/i);
    const dropZone = dropText.closest("div")!.parentElement!;

    fireEvent.dragOver(dropZone);
    fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Server busy");
    });

    fireEvent.click(screen.getByRole("button", { name: /Retry Upload/i }));

    await waitFor(() => {
      expect(onUploadComplete).toHaveBeenCalledTimes(1);
    });
    expect(uploadSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(
      'Uploaded "slides.pdf"'
    );
  });
});

describe("SummaryPanel and PdfViewerPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("generates, refreshes, and handles summary errors", async () => {
    vi.spyOn(summaryApi, "generateSummary")
      .mockRejectedValueOnce(new Error("Summary unavailable"))
      .mockResolvedValueOnce({
        document_id: "doc-1",
        content: "Initial summary.",
        model_name: "llama-3.1-8b-instant",
        updated_at: "2026-01-01T00:00:00Z",
      })
      .mockResolvedValueOnce({
        document_id: "doc-1",
        content: "Refreshed summary.",
        model_name: "llama-3.1-8b-instant",
        updated_at: "2026-01-01T00:01:00Z",
      });

    render(<SummaryPanel documentId="doc-1" />);

    fireEvent.click(screen.getByRole("button", { name: /Generate Summary/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Summary unavailable");
    });

    fireEvent.click(screen.getByRole("button", { name: /Generate Summary/i }));
    await waitFor(() => {
      expect(screen.getByText("Initial summary.")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Summary/i }));
    await waitFor(() => {
      expect(screen.getByText("Refreshed summary.")).toBeInTheDocument();
    });
  });

  it("highlights and scrolls to cited PDF section", () => {
    const scrollMock = vi.fn();
    Element.prototype.scrollIntoView = scrollMock;

    const doc: DocumentDetail = {
      id: "pdf-1",
      filename: "guide.pdf",
      file_type: "pdf",
      mime_type: "application/pdf",
      file_size: 2048,
      status: "ready",
      error_message: null,
      page_count: 2,
      duration_seconds: null,
      segment_count: 0,
      media_url: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      extracted_text: "Page one overview.\n\nPage two covers ChromaDB vectors.",
      segments: [],
    };

    render(
      <PdfViewerPanel
        document={doc}
        citationTarget={{
          pageNumber: 2,
          snippet: "ChromaDB vectors",
          nonce: 1,
        }}
      />
    );

    expect(
      screen.getByText(/Viewing citation from Page 2/i)
    ).toBeInTheDocument();
    expect(scrollMock).toHaveBeenCalled();
  });
});

describe("ChatPanel, MediaPlayer, TimestampSearch, and TranscriptPanel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads chat history, streams SSE tokens, supports stop, and handles citation clicks", async () => {
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValueOnce({
      items: [
        {
          id: "h1",
          role: "user",
          content: "Earlier question",
          citations: [],
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
    });

    vi.spyOn(chatApi, "streamChatQuestion").mockImplementation(
      async (_docId, _q, handlers) => {
        handlers.onToken("ChromaDB ");
        handlers.onDone({
          message_id: "m2",
          answer: "ChromaDB stores vectors.",
          citations: [
            {
              start_time: 14,
              end_time: 20,
              page_number: null,
              snippet: "ChromaDB",
            },
          ],
          created_at: "2026-01-01T00:00:05Z",
        });
      }
    );

    const onSeek = vi.fn();
    render(
      <ChatPanel
        documentId="vid-1"
        fileType="video"
        onSeekTimestamp={onSeek}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("Earlier question")).toBeInTheDocument();
    });

    const input = screen.getByLabelText(/Ask a question/i);
    fireEvent.change(input, { target: { value: "What stores vectors?" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("ChromaDB stores vectors.")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Play 00:14/i }));
    expect(onSeek).toHaveBeenCalledWith(14);
  });

  it("allows stopping an in-flight stream cleanly", async () => {
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValueOnce({ items: [] });
    vi.spyOn(chatApi, "streamChatQuestion").mockImplementation(
      (_docId, _q, _handlers, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );

    render(<ChatPanel documentId="vid-1" fileType="video" />);
    const input = screen.getByLabelText(/Ask a question/i);
    fireEvent.change(input, { target: { value: "Long question" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    const stopBtn = await screen.findByRole("button", { name: /^Stop$/i });
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(screen.getByText("(Response stopped.)")).toBeInTheDocument();
    });
  });

  it("renders MediaPlayer for audio/video, seeks on repeated clicks, and renders TimestampSearch & TranscriptPanel", async () => {
    const playMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: playMock,
    });

    const { container, rerender } = render(
      <MediaPlayer
        mediaUrl="/api/media/a1"
        fileType="audio"
        filename="podcast.mp3"
        durationSeconds={60}
        seekRequest={{ time: 12, nonce: 1 }}
      />
    );

    const audio = container.querySelector("audio")!;
    expect(audio).toBeInTheDocument();
    await act(async () => {
      fireEvent(audio, new Event("loadedmetadata"));
    });
    expect(audio.currentTime).toBe(12);
    expect(playMock).toHaveBeenCalledTimes(1);

    Object.defineProperty(audio, "readyState", { configurable: true, value: 2 });
    await act(async () => {
      rerender(
        <MediaPlayer
          mediaUrl="/api/media/a1"
          fileType="audio"
          filename="podcast.mp3"
          durationSeconds={60}
          seekRequest={{ time: 12, nonce: 2 }}
        />
      );
    });
    expect(playMock).toHaveBeenCalledTimes(2);

    vi.spyOn(tsApi, "searchTimestamps")
      .mockResolvedValueOnce({
        results: [
          {
            document_id: "a1",
            start_time: 25,
            end_time: 31,
            text: "ChromaDB discussion",
            score: 1.4,
          },
        ],
      })
      .mockResolvedValueOnce({ results: [] });

    const onSeek = vi.fn();
    render(<TimestampSearch documentId="a1" onSeekTimestamp={onSeek} />);

    const tsInput = screen.getByLabelText(/Search topic in media/i);
    fireEvent.change(tsInput, { target: { value: "ChromaDB" } });
    fireEvent.keyDown(tsInput, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText("ChromaDB discussion")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /^Play$/i }));
    expect(onSeek).toHaveBeenCalledWith(25);

    fireEvent.change(tsInput, { target: { value: "Missing" } });
    fireEvent.click(screen.getByRole("button", { name: /^Search$/i }));
    await waitFor(() => {
      expect(screen.getByText(/No matching timestamps found/i)).toBeInTheDocument();
    });

    render(
      <TranscriptPanel
        segments={[{ id: "s1", segment_index: 0, start_time: 5, end_time: 9, text: "Opening line" }]}
        onSeekTimestamp={onSeek}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "00:05" }));
    expect(onSeek).toHaveBeenCalledWith(5);
  });

  it("ignores stale ChatPanel stream and SummaryPanel responses after switching documentId", async () => {
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValue({ items: [] });

    let rejectStreamA!: (err: Error) => void;
    vi.spyOn(chatApi, "streamChatQuestion").mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectStreamA = reject;
        })
    );

    let resolveSummaryA!: (res: {
      document_id: string;
      content: string;
      model_name: string;
      updated_at: string;
    }) => void;
    vi.spyOn(summaryApi, "generateSummary").mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSummaryA = resolve;
        })
    );

    const { rerender } = render(
      <>
        <SummaryPanel documentId="doc-a" />
        <ChatPanel documentId="doc-a" fileType="pdf" />
      </>
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Summary/i }));
    const chatInput = screen.getByLabelText(/Ask a question/i);
    fireEvent.change(chatInput, { target: { value: "Question A" } });
    fireEvent.click(screen.getByRole("button", { name: /^Ask$/i }));

    rerender(
      <>
        <SummaryPanel documentId="doc-b" />
        <ChatPanel documentId="doc-b" fileType="pdf" />
      </>
    );

    // Late resolution/rejection from doc-a must not pollute doc-b
    resolveSummaryA({
      document_id: "doc-a",
      content: "Stale summary A",
      model_name: "llama-3.1-8b-instant",
      updated_at: "2026-01-01T00:00:00Z",
    });
    rejectStreamA(new Error("Stale stream error A"));

    await waitFor(() => {
      expect(screen.queryByText("Stale summary A")).not.toBeInTheDocument();
      expect(screen.queryByText("Stale stream error A")).not.toBeInTheDocument();
    });
  });
});
