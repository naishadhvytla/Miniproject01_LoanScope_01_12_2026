import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "LoanScope gives indicative loan guidance. It is a student project, not a lender.",
};

export default function TermsPage() {
  return (
    <Container className="max-w-3xl py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Terms of use</h1>
      <p className="mt-3 text-muted-foreground">By using LoanScope you agree to these terms. Please read them with the <Link href="/privacy" className="text-accent underline">privacy notice</Link>.</p>

      <h2 className="mt-10 text-xl font-semibold">What LoanScope is</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>A student project that gives <strong>indicative</strong> eligibility, safe-amount and rate estimates. It is not a bank or an RBI-registered NBFC.</li>
        <li>Results are estimates from AI models and published-style lender rules. Final loan sanction is always subject to a lender&apos;s own checks and policies.</li>
        <li>Approvals, disbursals, repayment schedules and payments in LoanScope are simulations for demonstration. No real money moves; payments use test mode.</li>
        <li>The downloadable loan agreement is a watermarked sample and not a legal document.</li>
      </ul>

      <h2 className="mt-10 text-xl font-semibold">Your responsibilities</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>Upload only your own credit report, or synthetic test data. Do not upload anyone else&apos;s report.</li>
        <li>Give accurate profile details. Reports that do not match your profile are checked by a LoanScope officer.</li>
        <li>Keep your password private and sign out on shared devices.</li>
        <li>Do not try to break, overload or misuse the service, or to read other people&apos;s data.</li>
      </ul>

      <h2 className="mt-10 text-xl font-semibold">The AI assistant</h2>
      <p className="mt-3">The assistant explains loans and your own results. It can make mistakes, does not promise approval, and is not financial, tax or legal advice.</p>

      <h2 className="mt-10 text-xl font-semibold">Availability and changes</h2>
      <p className="mt-3">The service runs on a free hosting plan and may be slow to wake up, unavailable at times, or reset. Features and these terms may change; the version here is the current one.</p>

      <h2 className="mt-10 text-xl font-semibold">Complaints</h2>
      <p className="mt-3">Ask the LoanScope Assistant to “talk to a loan officer”. For a real loan, contact the lender&apos;s grievance officer first and then the RBI Integrated Ombudsman (cms.rbi.org.in).</p>
    </Container>
  );
}
