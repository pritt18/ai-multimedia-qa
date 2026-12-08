import { apiFetch } from "./client";
import type { TimestampSearchResponse } from "../types/api";

export function searchTimestamps(
  documentId: string,
  topic: string,
  limit = 8,
  signal?: AbortSignal
): Promise<TimestampSearchResponse> {
  return apiFetch<TimestampSearchResponse>(
    `/api/documents/${documentId}/timestamps/search`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, limit }),
      signal,
    }
  );
}
