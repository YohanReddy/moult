import "server-only";
import DodoPayments from "dodopayments";
import { env } from "@/lib/env";
import { AppError } from "@/server/errors";

/** The Dodo client. The environment is always explicit: the SDK's own default is live mode. */
export function dodo() {
  if (!env.DODO_PAYMENTS_API_KEY) throw new AppError("invalid", "Billing is not set up on this installation of Moult.");
  const target = env.DODO_API_STAND_IN ? { baseURL: env.DODO_API_STAND_IN } : { baseURL: null, environment: env.DODO_PAYMENTS_ENVIRONMENT };
  return new DodoPayments({ bearerToken: env.DODO_PAYMENTS_API_KEY, webhookKey: null, ...target });
}
