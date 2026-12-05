import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { consentCopy, consentTypes, CONSENT_VERSION } from "@/lib/profile/consents";

export const metadata: Metadata = {
  title: "Privacy and consent",
  description: "What LoanScope collects, why, how long it is kept, and how to withdraw consent or delete your account.",
};

const KEPT: [string, string][] = [
  ["Profile details (name, date of birth, contact, address, employment, income)", "Until you delete your account"],
  ["PAN", "Only a masked copy (XXXXX1234F) and a one-way hash; the full PAN is never stored"],
  ["Credit report PDF", "Up to 180 days, only with the “Store my credit reports” consent"],
  ["PDF password", "Never stored; used once in memory to open the file"],
  ["Results read from the report, eligibility and loan records", "Until you delete your account"],
  ["Assistant conversations (signed in)", "Until you delete them or your account"],
  ["Security and audit log (sign-ins, consents, decisions)", "Kept to show who did what; not used for marketing"],
];

export default function PrivacyPage() {
  return (
    <Container className="max-w-3xl py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Privacy and consent</h1>
      <p className="mt-3 text-muted-foreground">
        LoanScope is a student project that gives indicative loan guidance. It is not a bank or an RBI-registered NBFC and does not share your data with lenders. This notice
        follows the Digital Personal Data Protection Act 2023.
      </p>

      <h2 className="mt-10 text-xl font-semibold">What we use your data for</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>Reading your credit report and checking it belongs to you (name, date of birth, PAN).</li>
        <li>Working out eligibility, a safe loan amount and a likely rate for each product, and explaining why.</li>
        <li>Handling applications you submit, repayments, reminders and support requests.</li>
        <li>Keeping the service secure (sessions, rate limits, an audit log of sensitive actions).</li>
      </ul>
      <p className="mt-3">Protected traits such as gender, religion or caste are never used to decide eligibility.</p>

      <h2 className="mt-10 text-xl font-semibold">Your consents</h2>
      <p className="mt-2 text-sm text-muted-foreground">Version {CONSENT_VERSION}. Give or withdraw each one at any time in your account.</p>
      <dl className="mt-4 grid gap-4">
        {consentTypes.map((t) => (
          <div key={t} className="rounded-lg border border-line bg-surface p-4">
            <dt className="font-medium">{consentCopy[t].title}</dt>
            <dd className="mt-1 text-sm">{consentCopy[t].body}</dd>
            {consentCopy[t].requiredFor && <dd className="mt-1 text-xs text-muted-foreground">{consentCopy[t].requiredFor}.</dd>}
          </div>
        ))}
      </dl>

      <h2 className="mt-10 text-xl font-semibold">What is kept and for how long</h2>
      <div className="relative mt-4 overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-rail text-left">
            <tr>
              <th scope="col" className="p-3">Data</th>
              <th scope="col" className="p-3">Kept</th>
            </tr>
          </thead>
          <tbody>
            {KEPT.map(([what, how]) => (
              <tr key={what} className="border-t border-line align-top">
                <td className="p-3">{what}</td>
                <td className="p-3">{how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10 text-xl font-semibold">Who processes it</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>Hosting and database: the app and its database run on Voroa servers in India (Mumbai). Data travels over encrypted connections.</li>
        <li>AI: with your AI consent, report text and questions are sent to the configured AI provider to read reports and answer questions. Your PAN and phone number are removed first.</li>
        <li>Email and payments (if enabled): the email provider sends notifications; Razorpay test mode handles payment screens. They receive only what each task needs.</li>
      </ul>

      <h2 className="mt-10 text-xl font-semibold">Your rights</h2>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>See and correct your details on <Link href="/profile" className="text-accent underline">your account</Link> page.</li>
        <li>Withdraw any consent there; withdrawing report storage deletes every stored report.</li>
        <li>Delete your account and everything linked to it from the same page.</li>
        <li>Questions or complaints: ask the LoanScope Assistant to “talk to a loan officer”; a staff member replies in your notifications.</li>
      </ul>
    </Container>
  );
}
