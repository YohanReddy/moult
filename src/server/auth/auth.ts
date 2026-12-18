import "server-only";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { env } from "@/lib/env";
import { authDatabase } from "@/server/db/auth-adapter";
import { sendEmail } from "@/server/email";

function socialProviders() {
  const providers: Parameters<typeof betterAuth>[0]["socialProviders"] = {};
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    providers.github = { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET };
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    providers.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
  }
  return providers;
}

export const enabledSocialProviders = Object.keys(socialProviders()) as ("github" | "google")[];

export const auth = betterAuth({
  appName: "Moult",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: authDatabase,
  advanced: { database: { generateId: false } },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 10,
    sendResetPassword: async ({ user, url }) => {
      // Not awaited, per Better Auth guidance, so response timing does not reveal whether an account exists.
      void sendEmail({
        to: user.email,
        subject: "Reset your Moult password",
        text: `Someone asked to reset the password for your Moult account.\n\nReset it here: ${url}\n\nIf this was not you, ignore this email.`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      void sendEmail({
        to: user.email,
        subject: "Confirm your email for Moult",
        text: `Welcome to Moult.\n\nConfirm your email address to finish creating your account:\n${url}\n\nThe link expires in one hour.`,
      });
    },
  },
  socialProviders: socialProviders(),
  // Sign-in, sign-up and password reset are rate limited per IP by Better Auth (D18).
  rateLimit: { enabled: env.NODE_ENV !== "test", window: 60, max: 20 },
  plugins: [nextCookies()],
});
