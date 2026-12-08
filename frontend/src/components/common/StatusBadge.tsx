import type { DocumentStatus } from "../../types/api";

interface StatusBadgeProps {
  label: string;
  tone: "ok" | "warn" | "error" | "neutral";
}

const TONE_CLASSES: Record<StatusBadgeProps["tone"], string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-800",
  error: "border-rose-200 bg-rose-50 text-rose-700",
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
};

const DOT_CLASSES: Record<StatusBadgeProps["tone"], string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  error: "bg-rose-500",
  neutral: "bg-slate-400",
};

export function toneForDocumentStatus(
  status: DocumentStatus
): StatusBadgeProps["tone"] {
  switch (status) {
    case "ready":
      return "ok";
    case "processing":
    case "pending":
      return "warn";
    case "failed":
      return "error";
  }
}

export function StatusBadge({ label, tone }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${TONE_CLASSES[tone]}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[tone]}`}
      />
      <span>{label}</span>
    </span>
  );
}
