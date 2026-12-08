import { apiFetch } from "./client";
import type { SummaryResponse } from "../types/api";

export function generateSummary(
  documentId: string,
  refresh = false,
  signal?: AbortSignal
): Promise<SummaryResponse> {
  return apiFetch<SummaryResponse>(`/api/documents/${documentId}/summary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
    signal,
    timeoutMs: 90_000,
  });
}
