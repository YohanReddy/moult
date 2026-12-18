import type { Metadata } from "next";
import { Suspense } from "react";
import { SignInForm } from "@/components/auth/auth-forms";
import { enabledSocialProviders } from "@/server/auth/auth";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function Page() {
  return (
    <Suspense>
      <SignInForm providers={enabledSocialProviders} />
    </Suspense>
  );
}
