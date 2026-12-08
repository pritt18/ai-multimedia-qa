import type { HealthResponse } from "../../types/api";
import { SystemHealthIndicator } from "./SystemHealthIndicator";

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
  const renderReadyLabel = () => {
    if (healthLoading) {
      return { text: "Checking API...", dot: "bg-slate-400", color: "text-slate-600" };
    }
    if (healthError || !health) {
      return { text: "Backend Offline", dot: "bg-rose-500", color: "text-rose-700" };
    }
    if (health.status === "ok") {
      return { text: "System Ready", dot: "bg-emerald-500", color: "text-slate-700" };
    }
    return { text: "System Degraded", dot: "bg-amber-500", color: "text-amber-800" };
  };

  const readyLabel = renderReadyLabel();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-2.5 py-3 sm:gap-4 sm:px-6 sm:py-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          {onToggleSidebar && (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Toggle library sidebar"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 sm:h-9 sm:w-9 lg:hidden"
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

          <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600 sm:flex">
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

          <div className="min-w-0">
            <h1 className="text-[13px] font-semibold leading-tight tracking-tight text-slate-900 sm:text-lg">
              Multimodal AI Knowledge Assistant
            </h1>
            <p className="hidden text-xs text-slate-500 sm:block">
              PDF documents, audio, and video Q&amp;A with grounded citations
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <span className="inline-flex shrink-0 whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 sm:px-2.5 sm:text-xs">
            {documentCount} {documentCount === 1 ? "file" : "files"}
          </span>

          <span
            className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium sm:inline-flex ${readyLabel.color}`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${readyLabel.dot}`}
            />
            <span>{readyLabel.text}</span>
          </span>

          <SystemHealthIndicator
            health={health}
            healthLoading={healthLoading}
            healthError={healthError}
          />
        </div>
      </div>
    </header>
  );
}
