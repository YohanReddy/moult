import type { Metadata } from "next";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { roleLabels } from "@/lib/roles";
import { getSessionUser } from "@/server/auth/session";
import { inspectInvitation } from "@/server/services/workspaces";
import { AcceptInvitation } from "./accept-invitation";

export const metadata: Metadata = { title: "Invitation" };

const closedMessages = {
  invalid: "This invitation link is not valid. Ask for a new one.",
  revoked: "This invitation was withdrawn. Ask a workspace admin for a new one.",
  accepted: "This invitation has already been accepted.",
  expired: "This invitation has expired. Ask a workspace admin for a new one.",
} as const;

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [result, user] = await Promise.all([inspectInvitation(token), getSessionUser()]);
  const next = `/invite/${token}`;

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-16 sm:py-24">
      <main className="flex w-full max-w-sm flex-col gap-6 rounded-lg border bg-surface p-6">
        {result.state !== "open" ? (
          <>
            <h1 className="text-lg font-semibold tracking-tight">Invitation unavailable</h1>
            <p className="text-sm text-fg-muted">{closedMessages[result.state]}</p>
            <Link href="/app" className={buttonClasses({ variant: "secondary" })}>
              Go to Moult
            </Link>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-lg font-semibold tracking-tight">Join {result.invitation.workspaceName}</h1>
              <p className="text-sm text-fg-muted">
                You are invited as {roleLabels[result.invitation.role].toLowerCase()}. This invitation is for{" "}
                <span className="font-medium text-fg">{result.invitation.email}</span>.
              </p>
            </div>
            {user ? (
              <AcceptInvitation token={token} signedInAs={user.email} />
            ) : (
              <div className="flex flex-col gap-2">
                <Link href={`/sign-up?next=${encodeURIComponent(next)}`} className={buttonClasses({ variant: "primary" })}>
                  Create an account
                </Link>
                <Link href={`/sign-in?next=${encodeURIComponent(next)}`} className={buttonClasses({ variant: "secondary" })}>
                  Sign in
                </Link>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
