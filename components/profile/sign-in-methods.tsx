import Link from "next/link";
import { CircleCheck, KeyRound, Mail } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

/** Sign-in details. Accounts are created with a confirmed email (Voroa Auth). */
export function SignInMethods({ email }: { email: string }) {
  return (
    <div className="divide-y divide-line">
      <div className="flex flex-wrap items-center justify-between gap-3 py-5 first:pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <Mail className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">Email address</p>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{email}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-2.5 py-1 text-xs font-medium text-accent">
          <CircleCheck className="size-3.5" aria-hidden="true" />
          Verified
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5 last:pb-0">
        <div className="flex items-center gap-3">
          <KeyRound className="size-5 text-muted-foreground" aria-hidden="true" />
          <div>
            <p className="font-medium">Password</p>
            <p className="text-sm text-muted-foreground">We email you a secure link to set a new one.</p>
          </div>
        </div>
        <Link href="/forgot-password" className={buttonVariants({ variant: "secondary", size: "sm" })}>
          Change password
        </Link>
      </div>
    </div>
  );
}
