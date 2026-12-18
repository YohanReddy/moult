import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/auth-forms";
import { enabledSocialProviders } from "@/server/auth/auth";

export const metadata: Metadata = { title: "Create account", robots: { index: false } };

export default function Page() {
  return (
    <Suspense>
      <SignUpForm providers={enabledSocialProviders} />
    </Suspense>
  );
}
