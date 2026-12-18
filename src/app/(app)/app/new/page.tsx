import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { requireUser } from "@/server/auth/session";
import { listWorkspaces } from "@/server/services/workspaces";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function NewWorkspacePage() {
  const user = await requireUser("/app/new");
  const existing = await listWorkspaces(user.id);
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-16 sm:py-24">
      <main className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <p className="text-sm text-fg-muted">Welcome, {user.name.split(" ")[0]}</p>
          <h1 className="text-xl font-semibold tracking-tight">Set up your changelog</h1>
          <p className="text-sm text-fg-muted">You can change all of this later in settings.</p>
        </div>
        <OnboardingForm sitesDomain={env.SITES_DOMAIN} />
        {existing.length ? (
          <Link href={`/app/${existing[0].slug}/updates`} className="text-center text-sm text-fg-muted hover:text-fg hover:underline">
            Back to {existing[0].name}
          </Link>
        ) : null}
      </main>
    </div>
  );
}
