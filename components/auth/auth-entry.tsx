"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { GoogleButton } from "@/components/auth/google-button";
import { LoginForm, SignupForm } from "@/components/auth/auth-forms";
import { Alert } from "@/components/ui/alert";
import { safeNextPath } from "@/lib/auth/redirect";
import { publicEnv } from "@/lib/env";

/** Signed-in visitors skip the sign-in pages (checked in the browser so the pages can be static). */
function useRedirectIfSignedIn(target: string) {
  const router = useRouter();
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { signedIn?: boolean }) => {
        if (alive && d.signedIn) window.location.replace(target);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [router, target]);
}

export function LoginEntry() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"), "/dashboard");
  useRedirectIfSignedIn(next);
  return (
    <>
      {params.get("error") && (
        <Alert tone="error" className="mb-5" title="That sign-in didn't work">
          Please try again.
        </Alert>
      )}
      <div className="grid gap-6">
        {publicEnv.NEXT_PUBLIC_GOOGLE_LOGIN === "on" && (
          <>
            <GoogleButton next={next} />
            <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              or with your email
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}
        <LoginForm next={next} />
      </div>
    </>
  );
}

export function SignupEntry() {
  useRedirectIfSignedIn("/dashboard");
  return (
    <div className="grid gap-6">
      {publicEnv.NEXT_PUBLIC_GOOGLE_LOGIN === "on" && <GoogleButton next="/profile" />}
      <SignupForm />
    </div>
  );
}
