import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { Container } from "@/components/layout/container";
import { CompletenessMeter } from "@/components/profile/completeness-meter";
import { ConsentsPanel } from "@/components/profile/consents-panel";
import { DeleteAccount } from "@/components/profile/delete-account";
import { InviteLink } from "@/components/profile/invite-link";
import { EmploymentForm } from "@/components/profile/employment-form";
import { FinancialsForm } from "@/components/profile/financials-form";
import { PanForm } from "@/components/profile/pan-form";
import { PersonalForm } from "@/components/profile/personal-form";
import { ProfileSection } from "@/components/profile/section";
import { SessionsPanel } from "@/components/profile/sessions-panel";
import { SignInMethods } from "@/components/profile/sign-in-methods";
import { buttonVariants } from "@/components/ui/button";
import { getMyProfile, getSession, listSessions, requireUser } from "@/lib/auth/session";
import { profileCompleteness, profileRequirements } from "@/lib/profile/completeness";
import { currentConsents, type ConsentType } from "@/lib/profile/consents";
import { appUrl } from "@/lib/app-url";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

const nav = [
  { href: "#personal", label: "Personal" },
  { href: "#employment", label: "Employment" },
  { href: "#financials", label: "Financials" },
  { href: "#documents", label: "Documents" },
  { href: "#consents", label: "Consents" },
  { href: "#sign-in", label: "Sign-in and security" },
];

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  const profile = await getMyProfile();
  if (!profile) throw new Error("Profile missing for signed-in user");

  const [consentRows, reports, sessions, session, invited] = await Promise.all([
    sql<{ type: string; granted: boolean; granted_at: string | null; revoked_at: string | null; created_at: string }>(
      "select type, granted, granted_at, revoked_at, created_at from public.consents where user_id = $1",
      [user.id],
    ),
    sql<{ id: string; bureau: string | null; status: string; report_date: string | null; expires_at: string | null; created_at: string }>(
      "select id, bureau, status, report_date, expires_at, created_at from public.credit_reports where user_id = $1 order by created_at desc",
      [user.id],
    ),
    listSessions(user.id),
    getSession(),
    sql<{ n: number }>("select count(*)::int as n from public.profiles where referred_by = $1", [user.id]),
  ]);
  const invitedCount = invited[0]?.n ?? 0;

  const requirements = profileRequirements(profile);
  const percent = profileCompleteness(profile);
  const consents = currentConsents(consentRows ?? []);
  const consentState = Object.fromEntries(
    Object.entries(consents).map(([type, row]) => [
      type,
      { granted: Boolean(row?.granted), at: row ? (row.granted ? row.granted_at : row.revoked_at) : null },
    ]),
  ) as Record<ConsentType, { granted: boolean; at: string | null }>;
  const currentSessionId = session?.sessionId ?? null;

  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold">Your account</h1>
      <p className="mt-2 text-muted-foreground">
        {profile.full_name ? `Signed in as ${profile.full_name}.` : "Complete your details to check eligibility."}
      </p>

      <div className="mt-8 rounded-xl border border-line bg-rail p-5 sm:p-6">
        <CompletenessMeter percent={percent} requirements={requirements} />
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="Account sections" className="hidden lg:block">
          <ul className="sticky top-24 space-y-1 text-sm">
            {nav.map((item) => (
              <li key={item.href}>
                <a href={item.href} className="block rounded-md px-3 py-2 text-muted-foreground hover:bg-rail hover:text-foreground">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="grid min-w-0 gap-8">
          <ProfileSection id="personal" title="Personal details" description="Your name and date of birth must match your credit report, or the report will be sent for manual review.">
            <PersonalForm
              defaults={{
                full_name: profile.full_name ?? "",
                dob: profile.dob ?? "",
                gender: (profile.gender ?? "") as "",
                phone: nationalPhone(profile.phone),
                address_line1: profile.address_line1 ?? "",
                address_line2: profile.address_line2 ?? "",
                city: profile.city ?? "",
                state: (profile.state ?? "") as never,
                pincode: profile.pincode ?? "",
              }}
            />
            <div className="mt-8 border-t border-line pt-6">
              <PanForm masked={profile.pan_masked} />
            </div>
          </ProfileSection>

          <ProfileSection id="employment" title="Employment">
            <EmploymentForm
              defaults={{
                employment_type: (profile.employment_type ?? "") as never,
                employer_name: profile.employer_name ?? "",
                profession: profile.profession ?? "",
                years_in_current_job: profile.years_in_current_job?.toString() ?? "",
                total_experience_years: profile.total_experience_years?.toString() ?? "",
              }}
            />
          </ProfileSection>

          <ProfileSection id="financials" title="Financials" description="Monthly figures in rupees. These set how much EMI you can safely afford.">
            <FinancialsForm
              emisFromReport={null}
              defaults={{
                monthly_income: profile.monthly_income?.toString() ?? "",
                other_income: profile.other_income?.toString() ?? "",
                monthly_expenses: profile.monthly_expenses?.toString() ?? "",
                existing_emis: profile.existing_emis?.toString() ?? "",
                dependants: profile.dependants?.toString() ?? "",
                residence_type: (profile.residence_type ?? "") as never,
              }}
            />
          </ProfileSection>

          <ProfileSection id="documents" title="Documents" description="Credit reports stay valid for 90 days from their report date.">
            {reports && reports.length > 0 ? (
              <ul className="divide-y divide-line">
                {reports.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="flex items-center gap-3">
                      <FileText className="size-5 text-muted-foreground" aria-hidden="true" />
                      <span>
                        <Link href={`/credit-report/${r.id}`} className="block font-medium uppercase hover:text-accent">
                          {r.bureau ?? "Credit report"}
                        </Link>
                        <span className="block text-sm text-muted-foreground">
                          Uploaded {dateFmt.format(new Date(r.created_at))}
                          {r.expires_at && `, valid until ${dateFmt.format(new Date(r.expires_at))}`}
                        </span>
                      </span>
                    </span>
                    <span className="text-sm capitalize text-muted-foreground">{r.status.replace("_", " ")}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-sm text-muted-foreground">No credit reports yet. Upload one to see where you are eligible.</p>
                <Link href="/credit-report/upload" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  Upload a credit report
                </Link>
              </div>
            )}
          </ProfileSection>

          <ProfileSection id="consents" title="Consents" description="Under the Digital Personal Data Protection Act 2023 you can give or withdraw each consent at any time.">
            <ConsentsPanel state={consentState} />
          </ProfileSection>

          {profile.referral_code && (
            <ProfileSection id="invite" title="Invite friends" description="Share your link. Friends who sign up with it are counted here. There are no rewards: LoanScope is a free guidance tool.">
              <InviteLink url={appUrl(`/r/${profile.referral_code}`)} />
              <p className="mt-3 text-sm text-muted-foreground">
                {invitedCount === 0 ? "No one has joined with your link yet." : `${invitedCount} ${invitedCount === 1 ? "person has" : "people have"} joined with your link.`}
              </p>
            </ProfileSection>
          )}

          <ProfileSection id="sign-in" title="Sign-in and security">
            <SignInMethods email={profile.email} />
            <h3 className="mt-10 font-sans text-base font-semibold">Where you&apos;re signed in</h3>
            <div className="mt-4">
              <SessionsPanel sessions={sessions.map((s) => ({ ...s, created_at: String(s.created_at), last_active_at: String(s.last_active_at) }))} currentId={currentSessionId} />
            </div>
            <h3 className="mt-10 font-sans text-base font-semibold">Delete account</h3>
            <div className="mt-4">
              <DeleteAccount />
            </div>
          </ProfileSection>
        </div>
      </div>
    </Container>
  );
}

/** +919876543210 -> "9876543210" for the form (other countries keep their prefix). */
function nationalPhone(phone: string | null): string {
  if (!phone) return "";
  return phone.startsWith("+91") && phone.length === 13 ? phone.slice(3) : phone;
}
