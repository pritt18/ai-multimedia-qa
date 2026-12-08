import type { DocumentStatus } from "../../types/api";

interface StatusBadgeProps {
  label: string;
  tone: "ok" | "warn" | "error" | "neutral";
}

const TONE_CLASSES: Record<StatusBadgeProps["tone"], string> = {
  ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  warn: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  error: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  neutral: "bg-slate-800 text-slate-300 border-slate-700",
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
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}
