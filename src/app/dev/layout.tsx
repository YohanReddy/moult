import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Development-only reference routes. They 404 in every other environment. */
export default function DevLayout({ children }: LayoutProps<"/dev">) {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <TooltipProvider delayDuration={400}>
      {children}
      <Toaster />
    </TooltipProvider>
  );
}
