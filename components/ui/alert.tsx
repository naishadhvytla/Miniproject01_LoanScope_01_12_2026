import { CircleAlert, CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const styles = {
  info: { box: "border-line bg-rail text-foreground", icon: Info, iconClass: "text-accent" },
  success: { box: "border-teal/30 bg-teal-soft text-foreground", icon: CircleCheck, iconClass: "text-success" },
  warning: { box: "border-gold/40 bg-gold-soft text-foreground", icon: CircleAlert, iconClass: "text-gold-text" },
  error: { box: "border-danger/30 bg-danger-soft text-foreground", icon: CircleAlert, iconClass: "text-danger" },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  className,
}: {
  tone?: keyof typeof styles;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const s = styles[tone];
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-lg border p-4 text-sm", s.box, className)}
    >
      <s.icon className={cn("mt-0.5 size-5 shrink-0", s.iconClass)} aria-hidden="true" />
      <div className="grid gap-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="leading-relaxed">{children}</div>}
      </div>
    </div>
  );
}
