import type { HealthResponse } from "../types/api";

export function resolveApiBaseUrl(
  configuredUrl: string | undefined,
  isProd: boolean
): string {
  const normalized = (configuredUrl ?? "").trim().replace(/\/+$/, "");
  if (normalized) return normalized;
  return isProd ? "" : "http://localhost:8000";
}

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env.VITE_API_URL,
  import.meta.env.PROD
);

const DEFAULT_TIMEOUT_MS = 30_000;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

async function executeFetch(
  path: string,
  options?: ApiFetchOptions
): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: callerSignal, ...init } =
    options ?? {};

  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timerId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (timedOut) {
      throw new ApiError("Request timed out. Please try again.", 408);
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      "Unable to reach the server. Please check that the backend is running.",
      0
    );
  } finally {
    window.clearTimeout(timerId);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

async function parseApiError(response: Response): Promise<ApiError> {
  let detail = `Request failed with status ${response.status}`;
  try {
    const data = (await response.json()) as { detail?: string };
    if (data.detail) {
      detail = data.detail;
    }
  } catch {
    // Non-JSON error body
  }
  return new ApiError(detail, response.status);
}

export async function apiFetch<T>(
  path: string,
  options?: ApiFetchOptions
): Promise<T> {
  const response = await executeFetch(path, options);

  if (!response.ok) {
    throw await parseApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError("Malformed JSON response from server.", response.status);
  }
}

function isHealthResponsePayload(data: unknown): data is HealthResponse {
  if (!data || typeof data !== "object") return false;
  const candidate = data as Partial<HealthResponse>;
  return (
    (candidate.status === "ok" || candidate.status === "degraded") &&
    typeof candidate.database === "string" &&
    typeof candidate.vector_store === "string"
  );
}

export async function fetchHealth(
  signal?: AbortSignal
): Promise<HealthResponse> {
  const response = await executeFetch("/api/health", { signal });

  if (response.ok) {
    try {
      return (await response.json()) as HealthResponse;
    } catch {
      throw new ApiError("Malformed JSON response from server.", response.status);
    }
  }

  if (response.status === 503) {
    try {
      const data: unknown = await response.json();
      if (isHealthResponsePayload(data)) {
        return data;
      }
      if (
        data &&
        typeof data === "object" &&
        "detail" in data &&
        typeof (data as { detail?: unknown }).detail === "string"
      ) {
        throw new ApiError(
          (data as { detail: string }).detail,
          response.status
        );
      }
    } catch (err: unknown) {
      if (err instanceof ApiError) throw err;
    }
  }

  throw await parseApiError(response);
}
