import type { HealthResponse } from "../../types/api";
import { StatusBadge } from "../common/StatusBadge";

interface HeaderProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  healthError: string | null;
  documentCount?: number;
  onToggleSidebar?: () => void;
}

export function Header({
  health,
  healthLoading,
  healthError,
  documentCount = 0,
  onToggleSidebar,
}: HeaderProps) {
  const renderStatus = () => {
    if (healthLoading) {
      return <StatusBadge label="Checking API..." tone="neutral" />;
    }
    if (healthError || !health) {
      return <StatusBadge label="Backend Offline" tone="error" />;
    }
    if (health.status === "ok") {
      return <StatusBadge label="System Ready" tone="ok" />;
    }
    return <StatusBadge label="System Degraded" tone="warn" />;
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Toggle library sidebar"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 lg:hidden"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>
          )}

          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 ring-1 ring-indigo-500/30">
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 3v3m6.36-.64-2.12 2.12M21 12h-3m.64 6.36-2.12-2.12M12 18v3m-6.36.64 2.12-2.12M6 12H3m-.64-6.36 2.12 2.12"
              />
            </svg>
          </div>

          <div>
            <h1 className="text-base font-semibold tracking-tight text-white sm:text-lg">
              Multimodal AI Knowledge Assistant
            </h1>
            <p className="hidden text-xs text-slate-400 sm:block">
              PDF documents, audio, and video Q&amp;A with grounded citations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 sm:inline-flex">
            {documentCount} {documentCount === 1 ? "file" : "files"}
          </span>
          {renderStatus()}
          {health && (
            <span className="hidden text-xs text-slate-400 md:inline">
              DB: {health.database} · Vector: {health.vector_store}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
