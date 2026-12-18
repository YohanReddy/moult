import Link from "next/link";
import { Toaster } from "@/components/ui/toaster";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-canvas px-4 py-16 sm:py-24">
      <Link href="/" className="mb-10 flex items-center gap-2 rounded-sm text-base font-semibold tracking-tight">
        <span aria-hidden className="grid size-7 place-items-center rounded-md bg-fg text-sm text-canvas">M</span>
        Moult
      </Link>
      <main className="w-full max-w-sm">{children}</main>
      <Toaster />
    </div>
  );
}
