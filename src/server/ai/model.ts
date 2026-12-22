import "server-only";
import { createGateway } from "ai";
import { env } from "@/lib/env";

/*
 * The provider boundary (D60). Both models come from the environment and are reached through the
 * Vercel AI Gateway, so changing the provider is a setting and not a code change.
 */

const gateway = createGateway({
  ...(env.AI_GATEWAY_API_KEY ? { apiKey: env.AI_GATEWAY_API_KEY } : {}),
  ...(env.AI_GATEWAY_STAND_IN ? { baseURL: env.AI_GATEWAY_STAND_IN } : {}),
});

/** Without a model, AI does not appear anywhere in the app. */
export const aiConfigured = Boolean(env.AI_MODEL);
export const modelName = env.AI_MODEL ?? "";

/** Without it, only the search for similar updates is missing. */
export const embeddingModelName = env.AI_EMBEDDING_MODEL ?? "";
export const embeddingModel = () => gateway.embeddingModel(embeddingModelName);

export const languageModel = () => gateway(modelName);

/** Customers' unpublished work goes only to providers that do not train on it. */
export const providerOptions = { gateway: { disallowPromptTraining: true } };
