import type { Metadata } from "next";
import { Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { AppSkeleton } from "./app-skeleton";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppGroupLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      {/* Everything below reads the session, so it renders per request behind this boundary. */}
      <Suspense fallback={<AppSkeleton />}>{children}</Suspense>
      <Toaster />
    </>
  );
}
