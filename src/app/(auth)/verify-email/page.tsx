import type { Metadata } from "next";
import { Suspense } from "react";
import { VerifyEmailNotice } from "@/components/auth/auth-forms";

export const metadata: Metadata = { title: "Check your inbox", robots: { index: false } };

export default function Page() {
  return (
    <Suspense>
      <VerifyEmailNotice />
    </Suspense>
  );
}
