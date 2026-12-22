import type { ReactNode } from "react";

/** The narrow column shared by the subscription pages. */
export function SubscribeShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 px-5 py-16 text-md sm:px-8 sm:py-24">
      <h1 className="font-site-display text-2xl font-medium tracking-tight text-balance">{title}</h1>
      {children}
    </div>
  );
}

const problems = {
  invalid: { title: "This link doesn’t work", text: "It may have been cut off by your mail app. Open it again from the email, or copy the whole address." },
  expired: { title: "This link has expired", text: "Subscribe again and we’ll send you a new one." },
  full: { title: "This list is closed for now", text: "It isn’t taking new subscribers. Your address was not added." },
  gone: { title: "This address isn’t on the list", text: "It was removed, so it gets no email from us." },
  test: { title: "This is a test email", text: "In the real one, this link opens the reader’s own email settings." },
} as const;

export function LinkProblemPage({ problem, subscribeHref }: { problem: keyof typeof problems; subscribeHref: string | null }) {
  const { title, text } = problems[problem];
  return (
    <SubscribeShell title={title}>
      <p className="text-fg-muted">{text}</p>
      {subscribeHref && problem !== "test" ? (
        <p>
          <a href={subscribeHref} className="font-medium text-accent-text hover:underline">
            Go to the subscribe page
          </a>
        </p>
      ) : null}
    </SubscribeShell>
  );
}
