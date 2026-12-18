"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { authClient } from "@/lib/auth-client";

type Provider = "github" | "google";

function safeNext(value: string | null) {
  // Only same-origin paths, never protocol-relative URLs.
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/app";
}

export function AuthCard({ title, description, children, footer }: { title: string; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description ? <p className="text-sm text-fg-muted">{description}</p> : null}
      </div>
      <div className="rounded-lg border bg-surface p-5">{children}</div>
      {footer ? <p className="text-center text-sm text-fg-muted">{footer}</p> : null}
    </div>
  );
}

function SocialButtons({ providers, next }: { providers: Provider[]; next: string }) {
  const [pending, setPending] = useState<Provider | null>(null);
  if (!providers.length) return null;
  const labels: Record<Provider, string> = { github: "Continue with GitHub", google: "Continue with Google" };
  return (
    <>
      <div className="flex flex-col gap-2">
        {providers.map((provider) => (
          <Button
            key={provider}
            loading={pending === provider}
            onClick={async () => {
              setPending(provider);
              const { error } = await authClient.signIn.social({ provider, callbackURL: next });
              if (error) {
                setPending(null);
                toast.error(error.message ?? "Could not start sign in.");
              }
            }}
          >
            {labels[provider]}
          </Button>
        ))}
      </div>
      <div className="my-5 flex items-center gap-3 text-xs text-fg-subtle">
        <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}

export function SignInForm({ providers }: { providers: Provider[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    setPending(true);
    setError(null);
    setUnverified(null);
    const { error } = await authClient.signIn.email({ email, password: String(form.get("password")), callbackURL: next });
    setPending(false);
    if (error) {
      if (error.status === 403) setUnverified(email);
      else setError(error.message ?? "Could not sign in.");
      return;
    }
    router.push(next);
    router.refresh();
  }

  return (
    <AuthCard
      title="Sign in to Moult"
      footer={
        <>
          New to Moult?{" "}
          <Link className="font-medium text-accent-text hover:underline" href={`/sign-up${next !== "/app" ? `?next=${encodeURIComponent(next)}` : ""}`}>
            Create an account
          </Link>
        </>
      }
    >
      <SocialButtons providers={providers} next={next} />
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate={false}>
        <Field>
          <Label htmlFor="email">Email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link href="/forgot-password" className="text-xs text-fg-muted hover:text-fg hover:underline">
              Forgot password?
            </Link>
          </div>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        {unverified ? (
          <div role="alert" className="flex flex-col gap-2 rounded-md bg-warning-subtle p-3 text-sm text-warning-subtle-fg">
            Confirm your email address before signing in.
            <ResendVerification email={unverified} />
          </div>
        ) : null}
        <Button type="submit" variant="primary" loading={pending}>
          Sign in
        </Button>
      </form>
    </AuthCard>
  );
}

function ResendVerification({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  return (
    <Button
      size="sm"
      className="self-start"
      loading={state === "sending"}
      disabled={state === "sent"}
      onClick={async () => {
        setState("sending");
        const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/app" });
        if (error) {
          setState("idle");
          toast.error(error.message ?? "Could not send the email.");
        } else {
          setState("sent");
          toast.success("Verification email sent");
        }
      }}
    >
      {state === "sent" ? "Email sent" : "Resend verification email"}
    </Button>
  );
}

export function SignUpForm({ providers }: { providers: Provider[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    if (password.length < 10) {
      setError({ field: "password", message: "Use at least 10 characters." });
      return;
    }
    setPending(true);
    setError(null);
    const { error } = await authClient.signUp.email({
      name: String(form.get("name")).trim(),
      email,
      password,
      callbackURL: next,
    });
    setPending(false);
    if (error) {
      setError({ message: error.message ?? "Could not create the account." });
      return;
    }
    router.push(`/verify-email?email=${encodeURIComponent(email)}`);
  }

  return (
    <AuthCard
      title="Create your Moult account"
      description="Publish your first changelog in a few minutes."
      footer={
        <>
          Already have an account?{" "}
          <Link className="font-medium text-accent-text hover:underline" href="/sign-in">
            Sign in
          </Link>
        </>
      }
    >
      <SocialButtons providers={providers} next={next} />
      <form className="flex flex-col gap-4" onSubmit={onSubmit}>
        <Field>
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" autoComplete="name" required maxLength={80} />
        </Field>
        <Field>
          <Label htmlFor="email">Work email</Label>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field>
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            aria-invalid={error?.field === "password" || undefined}
            aria-describedby="password-hint"
          />
          <FieldHint id="password-hint">At least 10 characters.</FieldHint>
        </Field>
        {error ? <FieldError>{error.message}</FieldError> : null}
        <Button type="submit" variant="primary" loading={pending}>
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}

export function VerifyEmailNotice() {
  const params = useSearchParams();
  const email = params.get("email");
  return (
    <AuthCard
      title="Check your inbox"
      description={
        email ? (
          <>
            We sent a confirmation link to <span className="font-medium text-fg">{email}</span>.
          </>
        ) : (
          "We sent you a confirmation link."
        )
      }
      footer={
        <Link className="font-medium text-accent-text hover:underline" href="/sign-in">
          Back to sign in
        </Link>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-fg-muted">
        <p>Open the link to confirm your address. You will be signed in and can create your workspace.</p>
        {email ? <ResendVerification email={email} /> : null}
      </div>
    </AuthCard>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <AuthCard title="Reset your password" description="We will email you a link to choose a new password.">
      {sent ? (
        <p role="status" className="text-sm text-fg-muted">
          If an account exists for that address, a reset link is on its way.
        </p>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setPending(true);
            const email = String(new FormData(event.currentTarget).get("email"));
            await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
            setPending(false);
            setSent(true);
          }}
        >
          <Field>
            <Label htmlFor="email">Email</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Button type="submit" variant="primary" loading={pending}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  if (!token) {
    return (
      <AuthCard title="Link not valid" description="This reset link is missing its token.">
        <Link className="text-sm font-medium text-accent-text hover:underline" href="/forgot-password">
          Request a new link
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const newPassword = String(new FormData(event.currentTarget).get("password"));
          if (newPassword.length < 10) return setError("Use at least 10 characters.");
          setPending(true);
          const { error } = await authClient.resetPassword({ newPassword, token });
          setPending(false);
          if (error) return setError(error.message ?? "This link has expired. Request a new one.");
          toast.success("Password updated. Sign in with your new password.");
          router.push("/sign-in");
        }}
      >
        <Field>
          <Label htmlFor="password">New password</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={10} />
        </Field>
        {error ? <FieldError>{error}</FieldError> : null}
        <Button type="submit" variant="primary" loading={pending}>
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
