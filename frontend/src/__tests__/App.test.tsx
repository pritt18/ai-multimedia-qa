import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as chatApi from "../api/chat";
import * as clientApi from "../api/client";
import * as docsApi from "../api/documents";
import * as summaryApi from "../api/summary";
import App from "../App";
import type { DocumentDetail, DocumentItem } from "../types/api";

describe("App full workspace workflows", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles empty workspace, polling from processing to ready PDF, citation navigation, and delete", async () => {
    vi.spyOn(clientApi, "fetchHealth").mockResolvedValue({
      status: "ok",
      app_name: "Multimodal AI Knowledge Assistant",
      environment: "development",
      database: "ok",
      vector_store: "ok",
    });

    const pendingPdf: DocumentItem = {
      id: "pdf-1",
      filename: "report.pdf",
      file_type: "pdf",
      mime_type: "application/pdf",
      file_size: 4096,
      status: "pending",
      error_message: null,
      page_count: null,
      duration_seconds: null,
      segment_count: 0,
      media_url: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    const readyDetail: DocumentDetail = {
      ...pendingPdf,
      status: "ready",
      page_count: 2,
      extracted_text: "Introduction text.\n\nDetails about PostgreSQL.",
      segments: [],
    };

    vi.spyOn(docsApi, "listDocuments")
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [{ ...pendingPdf, status: "ready", page_count: 2 }] })
      .mockResolvedValueOnce({ items: [{ ...pendingPdf, status: "ready", page_count: 2 }] });

    vi.spyOn(docsApi, "uploadDocument").mockResolvedValueOnce(pendingPdf);
    vi.spyOn(docsApi, "getDocument")
      .mockResolvedValueOnce({ ...pendingPdf, extracted_text: null, segments: [] })
      .mockResolvedValueOnce(readyDetail);
    vi.spyOn(docsApi, "getDocumentStatus").mockResolvedValueOnce({
      id: "pdf-1",
      status: "ready",
      error_message: null,
      updated_at: "2026-01-01T00:00:02Z",
    });
    vi.spyOn(docsApi, "deleteDocument").mockResolvedValueOnce(undefined);
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValue({
      items: [
        {
          id: "c1",
          role: "assistant",
          content: "PostgreSQL stores metadata.",
          citations: [
            {
              start_time: null,
              end_time: null,
              page_number: 2,
              snippet: "Details about PostgreSQL",
            },
          ],
          created_at: "2026-01-01T00:00:03Z",
        },
      ],
    });
    vi.spyOn(summaryApi, "generateSummary").mockResolvedValue({
      document_id: "pdf-1",
      content: "Report summary.",
      model_name: "llama-3.1-8b-instant",
      updated_at: "2026-01-01T00:00:03Z",
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("System Ready")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Select or upload a file to get started/i)
    ).toBeInTheDocument();

    const file = new File(["%PDF-1.4"], "report.pdf", {
      type: "application/pdf",
    });
    const inputs = screen.getAllByLabelText(/Choose document or media file/i);
    fireEvent.change(inputs[0], { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: /Upload File/i }));

    await waitFor(() => {
      expect(screen.getByText(/Processing “report\.pdf”/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Uploaded "report\.pdf" — processing started\./i)
      ).toBeInTheDocument();
    });

    await waitFor(
      () => {
        expect(screen.getByText("Extracted Document Text")).toBeInTheDocument();
      },
      { timeout: 3500 }
    );

    fireEvent.click(await screen.findByRole("button", { name: /^Jump to Page 2$/i }));
    expect(
      screen.getByText(/Viewing citation from Page 2/i)
    ).toBeInTheDocument();

    // Open delete confirmation dialog, cancel first, then confirm deletion
    fireEvent.click(screen.getByRole("button", { name: /^Delete File$/i }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Delete File$/i }));
    const dialog = screen.getByRole("dialog");
    const confirmBtn = dialog.querySelectorAll("button")[1];
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(
        screen.getByText(/Select or upload a file to get started/i)
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/Uploaded "report\.pdf"/i)
      ).not.toBeInTheDocument();
    });
  });

  it("renders failed state and audio/video workflow with player and transcript", async () => {
    vi.spyOn(clientApi, "fetchHealth").mockRejectedValueOnce(
      new Error("API unreachable")
    );

    const failedDoc: DocumentItem = {
      id: "fail-1",
      filename: "bad.pdf",
      file_type: "pdf",
      mime_type: "application/pdf",
      file_size: 100,
      status: "failed",
      error_message: "No extractable text found in PDF.",
      page_count: null,
      duration_seconds: null,
      segment_count: 0,
      media_url: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    const videoDoc: DocumentDetail = {
      id: "vid-1",
      filename: "demo.mp4",
      file_type: "video",
      mime_type: "video/mp4",
      file_size: 20480,
      status: "ready",
      error_message: null,
      page_count: null,
      duration_seconds: 30,
      segment_count: 1,
      media_url: "/api/media/vid-1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      extracted_text: "Demo transcript",
      segments: [
        {
          id: "seg-1",
          segment_index: 0,
          start_time: 8,
          end_time: 14,
          text: "Demo transcript",
        },
      ],
    };

    vi.spyOn(docsApi, "listDocuments").mockResolvedValueOnce({
      items: [failedDoc, videoDoc],
    });
    vi.spyOn(docsApi, "getDocument").mockImplementation(async (id) =>
      id === "vid-1"
        ? videoDoc
        : { ...failedDoc, extracted_text: null, segments: [] }
    );
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValue({ items: [] });

    const playMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: playMock,
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Backend Offline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("bad.pdf"));
    await waitFor(() => {
      expect(
        screen.getByText("No extractable text found in PDF.")
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("demo.mp4"));
    await waitFor(() => {
      expect(screen.getByText("Media Player")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "00:08" }));
    expect(screen.getByText("Jumped to 00:08")).toBeInTheDocument();
  });

  it("prevents stale document details from overwriting when switching documents rapidly and supports connection retry", async () => {
    vi.spyOn(clientApi, "fetchHealth")
      .mockRejectedValueOnce(new Error("Offline initially"))
      .mockResolvedValueOnce({
        status: "ok",
        app_name: "Multimodal AI Knowledge Assistant",
        environment: "development",
        database: "ok",
        vector_store: "ok",
      });

    const docA: DocumentItem = {
      id: "doc-a",
      filename: "first.pdf",
      file_type: "pdf",
      mime_type: "application/pdf",
      file_size: 100,
      status: "ready",
      error_message: null,
      page_count: 1,
      duration_seconds: null,
      segment_count: 0,
      media_url: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const docB: DocumentItem = {
      ...docA,
      id: "doc-b",
      filename: "second.pdf",
    };

    let resolveDocA!: (val: DocumentDetail) => void;
    const docAPromise = new Promise<DocumentDetail>((resolve) => {
      resolveDocA = resolve;
    });

    vi.spyOn(docsApi, "listDocuments")
      .mockResolvedValueOnce({ items: [docA, docB] })
      .mockResolvedValueOnce({ items: [docA, docB] });

    vi.spyOn(docsApi, "getDocument").mockImplementation((id) => {
      if (id === "doc-a") return docAPromise;
      return Promise.resolve({
        ...docB,
        extracted_text: "Second document unique body.",
        segments: [],
      });
    });
    vi.spyOn(chatApi, "fetchChatHistory").mockResolvedValue({ items: [] });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText("Backend Offline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Retry Connection/i }));
    await waitFor(() => {
      expect(screen.getByText("System Ready")).toBeInTheDocument();
    });

    // Click doc-a (slow), then immediately click doc-b (fast)
    fireEvent.click(screen.getByText("first.pdf"));
    fireEvent.click(screen.getByText("second.pdf"));

    await waitFor(() => {
      expect(screen.getByText("Second document unique body.")).toBeInTheDocument();
    });

    // Now resolve stale doc-a request; UI must still display doc-b
    resolveDocA({
      ...docA,
      extracted_text: "Stale first document body.",
      segments: [],
    });

    await waitFor(() => {
      expect(screen.getByText("Second document unique body.")).toBeInTheDocument();
    });
    expect(screen.queryByText("Stale first document body.")).not.toBeInTheDocument();
  });
});
