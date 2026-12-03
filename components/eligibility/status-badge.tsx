import { CircleCheck, CircleAlert, CircleX } from "lucide-react";
import type { EligibilityStatus, RiskBand } from "@/lib/eligibility/types";
import { cn } from "@/lib/utils";

const STATUS: Record<EligibilityStatus, { label: string; className: string; icon: typeof CircleCheck }> = {
  eligible: { label: "Eligible", className: "bg-teal-soft text-accent", icon: CircleCheck },
  conditionally_eligible: { label: "Eligible with changes", className: "bg-gold-soft text-gold-text", icon: CircleAlert },
  not_eligible: { label: "Not eligible now", className: "bg-danger-soft text-danger", icon: CircleX },
};

export function StatusBadge({ status, className }: { status: EligibilityStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", s.className, className)}>
      <s.icon className="size-3.5" aria-hidden="true" />
      {s.label}
    </span>
  );
}

export const statusLabel = (s: EligibilityStatus) => STATUS[s].label;

const RISK: Record<RiskBand, { label: string; className: string }> = {
  low: { label: "Low risk", className: "text-accent" },
  medium: { label: "Medium risk", className: "text-gold-text" },
  high: { label: "High risk", className: "text-danger" },
};

export function RiskLabel({ band }: { band: RiskBand }) {
  return <span className={cn("font-medium", RISK[band].className)}>{RISK[band].label}</span>;
}
