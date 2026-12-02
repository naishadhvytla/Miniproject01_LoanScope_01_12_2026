import { cn } from "@/lib/utils";

export const APPLICATION_STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-muted text-muted-foreground" },
  submitted: { label: "Submitted", className: "bg-rail text-foreground" },
  under_review: { label: "Under review", className: "bg-gold-soft text-gold-text" },
  approved: { label: "Approved", className: "bg-teal-soft text-accent" },
  rejected: { label: "Rejected", className: "bg-danger-soft text-danger" },
  disbursed: { label: "Disbursed", className: "bg-teal-soft text-accent" },
  active: { label: "Active", className: "bg-teal-soft text-accent" },
  closed: { label: "Closed", className: "bg-muted text-muted-foreground" },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
};

export function ApplicationStatus({ status, className }: { status: string; className?: string }) {
  const s = APPLICATION_STATUS[status] ?? { label: status, className: "bg-muted" };
  return <span className={cn("inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-medium", s.className, className)}>{s.label}</span>;
}
