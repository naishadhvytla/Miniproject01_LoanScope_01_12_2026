import { CircleCheck, CircleDashed } from "lucide-react";
import type { Requirement } from "@/lib/profile/completeness";

const sectionAnchor: Record<Requirement["section"], string> = {
  personal: "#personal",
  employment: "#employment",
  financials: "#financials",
  "sign-in": "#sign-in",
};

/** Progress ring + the list of what is still missing (PRD §4). */
export function CompletenessMeter({ percent, requirements }: { percent: number; requirements: Requirement[] }) {
  const missing = requirements.filter((r) => !r.done);
  const radius = 26;
  const circumference = 2 * Math.PI * radius;

  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
      <div className="relative size-20 shrink-0" role="img" aria-label={`Profile ${percent}% complete`}>
        <svg viewBox="0 0 64 64" className="size-20 -rotate-90">
          <circle cx="32" cy="32" r={radius} fill="none" stroke="var(--line)" strokeWidth="7" />
          <circle
            cx="32" cy="32" r={radius} fill="none" stroke="var(--brand-teal)" strokeWidth="7" strokeLinecap="round"
            strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-display text-lg font-semibold">{percent}%</span>
      </div>
      <div className="min-w-0">
        {missing.length === 0 ? (
          <p className="flex items-center gap-2 font-medium text-success">
            <CircleCheck className="size-5" aria-hidden="true" />
            Your profile is complete. Next, upload a credit report.
          </p>
        ) : (
          <>
            <p className="font-medium">
              {missing.length} {missing.length === 1 ? "detail" : "details"} left before eligibility can be checked
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {missing.map((r) => (
                <li key={r.key}>
                  <a
                    href={sectionAnchor[r.section]}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm hover:border-teal hover:text-accent"
                  >
                    <CircleDashed className="size-3.5" aria-hidden="true" />
                    {r.label}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
