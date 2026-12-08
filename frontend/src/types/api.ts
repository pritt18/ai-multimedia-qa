export type HealthStatus = "ok" | "degraded";
export type DependencyStatus = "ok" | "error";

export interface HealthResponse {
  status: HealthStatus;
  app_name: string;
  environment: string;
  database: DependencyStatus;
  vector_store: DependencyStatus;
}

export type FileType = "pdf" | "audio" | "video";
export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

export interface TranscriptSegment {
  id: string;
  segment_index: number;
  start_time: number;
  end_time: number;
  text: string;
}

export interface DocumentItem {
  id: string;
  filename: string;
  file_type: FileType;
  mime_type: string;
  file_size: number;
  status: DocumentStatus;
  error_message: string | null;
  page_count: number | null;
  duration_seconds: number | null;
  segment_count: number;
  media_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentDetail extends DocumentItem {
  extracted_text: string | null;
  segments: TranscriptSegment[];
}

export interface DocumentListResponse {
  items: DocumentItem[];
}

export interface DocumentStatusResponse {
  id: string;
  status: DocumentStatus;
  error_message: string | null;
  updated_at: string;
}

export interface SummaryResponse {
  document_id: string;
  content: string;
  model_name: string;
  updated_at: string;
}

export interface Citation {
  start_time: number | null;
  end_time: number | null;
  page_number: number | null;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  created_at: string;
}

export interface ChatHistoryResponse {
  items: ChatMessage[];
}

export interface ChatResponse {
  message: ChatMessage;
  citations: Citation[];
}

export interface TimestampMatch {
  document_id: string;
  start_time: number;
  end_time: number;
  text: string;
  score: number;
}

export interface TimestampSearchResponse {
  results: TimestampMatch[];
}

export interface SeekRequest {
  time: number;
  nonce: number;
}
