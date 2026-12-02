import { cn } from "@/lib/utils";

/**
 * LoanScope mark, redrawn as SVG from brand/01_Primary_Brand_Kit so it stays
 * crisp at any size and works on light and dark backgrounds. The ring and
 * handle use currentColor (navy on light, white on dark); the chart is teal.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <clipPath id="ls-lens">
          <circle cx="26" cy="26" r="17" />
        </clipPath>
      </defs>
      <g clipPath="url(#ls-lens)" fill="#00A878">
        <path d="M12.5 39 L18 33.5 L23.5 38 V46 H12.5 Z" />
        <rect x="25.5" y="31" width="6" height="15" />
        <path d="M33.5 46 V27 L39.5 20 V46 Z" />
      </g>
      <polyline
        points="9.5,34.5 17.5,26.5 23,31.5 34.5,17.5"
        fill="none"
        stroke="#00A878"
        strokeWidth="3.6"
        strokeLinejoin="miter"
        strokeLinecap="butt"
      />
      <path d="M30.5 13.5 L40.5 11 L38 21 Z" fill="#00A878" />
      <circle cx="26" cy="26" r="19.5" fill="none" stroke="currentColor" strokeWidth="4.4" />
      <path d="M40.5 40.5 L44 44" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
      <path d="M45.5 45.5 L55 55" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-navy dark:text-white", className)}>
      <LogoMark className={cn("size-8", markClassName)} />
      <span className="font-display text-[1.35rem] leading-none font-semibold tracking-[-0.02em]" aria-hidden="true">
        <span className="text-foreground">Loan</span>
        <span className="text-teal">Scope</span>
      </span>
      <span className="sr-only">LoanScope</span>
    </span>
  );
}
