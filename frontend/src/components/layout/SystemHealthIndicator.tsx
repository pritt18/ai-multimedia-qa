import { useEffect, useId, useRef, useState } from "react";

import type { HealthResponse } from "../../types/api";

export type HealthTone = "ok" | "warn" | "error" | "neutral";

export interface DerivedSystemHealth {
  tone: HealthTone;
  overallLabel: string;
  applicationStatus: string;
  databaseStatus: string;
  vectorStoreStatus: string;
  issueSummary: string | null;
}

function sanitizeHealthNotice(rawError: string | null): string {
  if (!rawError) {
    return "Backend API is currently unreachable.";
  }
  const trimmed = rawError.trim();
  const hasSensitivePattern =
    /postgresql|postgres|sqlite|chroma|traceback|exception|stack|password|secret|key=|token=|:\d{2,5}\/|http:\/\/|https:\/\//i.test(
      trimmed
    );
  if (hasSensitivePattern || trimmed.length > 110) {
    return "Backend API is currently unreachable.";
  }
  return trimmed;
}

export function deriveSystemHealth(
  health: HealthResponse | null,
  healthLoading: boolean,
  healthError: string | null
): DerivedSystemHealth {
  if (healthLoading && !health) {
    return {
      tone: "neutral",
      overallLabel: "Checking",
      applicationStatus: "Checking...",
      databaseStatus: "Checking...",
      vectorStoreStatus: "Checking...",
      issueSummary: null,
    };
  }

  if (healthError || !health) {
    return {
      tone: "error",
      overallLabel: "Offline",
      applicationStatus: "Unreachable",
      databaseStatus: "Unavailable",
      vectorStoreStatus: "Unavailable",
      issueSummary: sanitizeHealthNotice(healthError),
    };
  }

  const dbConnected = health.database === "ok";
  const vectorConnected = health.vector_store === "ok";
  const affected: string[] = [];
  if (!dbConnected) affected.push("Database");
  if (!vectorConnected) affected.push("Vector Store");

  if (health.status === "ok" && affected.length === 0) {
    return {
      tone: "ok",
      overallLabel: "Healthy",
      applicationStatus: "Healthy",
      databaseStatus: "Connected",
      vectorStoreStatus: "Connected",
      issueSummary: null,
    };
  }

  const tone: HealthTone = affected.length >= 2 ? "error" : "warn";
  const issueSummary =
    affected.length > 0
      ? `Affected ${affected.length === 1 ? "service" : "services"}: ${affected.join(", ")}`
      : "Application reports a degraded state.";

  return {
    tone,
    overallLabel: "Degraded",
    applicationStatus: "Degraded",
    databaseStatus: dbConnected ? "Connected" : "Disconnected",
    vectorStoreStatus: vectorConnected ? "Connected" : "Disconnected",
    issueSummary,
  };
}

const TRIGGER_TONE_CLASSES: Record<HealthTone, string> = {
  ok: "border-emerald-200 bg-emerald-50/50 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50",
  warn: "border-amber-200 bg-amber-50/80 text-amber-900 hover:border-amber-300 hover:bg-amber-50",
  error: "border-rose-200 bg-rose-50/80 text-rose-900 hover:border-rose-300 hover:bg-rose-50",
  neutral: "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
};

const DOT_TONE_CLASSES: Record<HealthTone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-rose-500",
  neutral: "bg-slate-400",
};

const STATUS_TEXT_CLASSES: Record<HealthTone, string> = {
  ok: "text-emerald-700",
  warn: "text-amber-800",
  error: "text-rose-700",
  neutral: "text-slate-600",
};

function rowTone(value: string): HealthTone {
  if (value === "Healthy" || value === "Connected") return "ok";
  if (value === "Degraded") return "warn";
  if (value === "Disconnected" || value === "Unreachable" || value === "Unavailable") {
    return "error";
  }
  return "neutral";
}

interface SystemHealthIndicatorProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
}

export function SystemHealthIndicator({
  health,
  healthLoading,
  healthError,
}: SystemHealthIndicatorProps) {
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const summary = deriveSystemHealth(health, healthLoading, healthError);
  const isOpen = pinnedOpen || hoverOpen;

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinnedOpen(false);
        setHoverOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (pinnedOpen) {
      setPinnedOpen(false);
      setHoverOpen(false);
    } else {
      setPinnedOpen(true);
    }
  };

  const rows = [
    { label: "Application", value: summary.applicationStatus },
    { label: "Database", value: summary.databaseStatus },
    { label: "Vector Store", value: summary.vectorStoreStatus },
  ];

  const accessibleLabel = `System Health: ${summary.overallLabel}. Application ${summary.applicationStatus}, Database ${summary.databaseStatus}, Vector Store ${summary.vectorStoreStatus}`;

  return (
    <div
      ref={containerRef}
      className="relative shrink-0"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") {
          setHoverOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") {
          setHoverOpen(false);
        }
      }}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-label={accessibleLabel}
        title={`System Health: ${summary.overallLabel}`}
        className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-xs font-medium transition sm:px-2.5 ${TRIGGER_TONE_CLASSES[summary.tone]}`}
      >
        <svg
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0 text-slate-600"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.9}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 12h4l2.5-6 4 12 2.5-6h5"
          />
        </svg>
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${DOT_TONE_CLASSES[summary.tone]}`}
        />
        <span className="hidden sm:inline">System Health</span>
      </button>

      {isOpen && (
        <div
          id={popoverId}
          role="region"
          aria-label="System health details"
          className="theme-card absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-1.5rem)] p-3.5 shadow-lg"
        >
          <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <span className="text-xs font-semibold text-slate-900">
              System Health
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${STATUS_TEXT_CLASSES[summary.tone]}`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${DOT_TONE_CLASSES[summary.tone]}`}
              />
              <span>{summary.overallLabel}</span>
            </span>
          </div>

          <dl className="space-y-2 text-xs">
            {rows.map((row) => {
              const tone = rowTone(row.value);
              return (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-3"
                >
                  <dt className="text-slate-600">{row.label}</dt>
                  <dd
                    className={`inline-flex items-center gap-1.5 font-medium ${STATUS_TEXT_CLASSES[tone]}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${DOT_TONE_CLASSES[tone]}`}
                    />
                    <span>{row.value}</span>
                  </dd>
                </div>
              );
            })}
          </dl>

          {summary.issueSummary && (
            <p
              role="status"
              className={`mt-2.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
                summary.tone === "error"
                  ? "border-rose-200 bg-rose-50 text-rose-800"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              {summary.issueSummary}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
