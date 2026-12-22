"use server";

import { refresh } from "next/cache";
import { actionContext } from "@/server/auth/session";
import { toResult } from "@/server/errors";
import { applySuggestion, draftFromSuggestion, saveAiSettings, type AiSettingsInput, type ApplyInput } from "@/server/services/ai";

export async function saveAiSettingsAction(slug: string, input: AiSettingsInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    await saveAiSettings(user.id, access.id, input);
    refresh();
  });
}

export async function applySuggestionAction(slug: string, updateId: string, input: ApplyInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    return applySuggestion(user.id, access.id, updateId, input);
  });
}

/** Returns the address of the new draft. */
export async function draftFromSuggestionAction(slug: string, input: ApplyInput, originalId?: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    const draft = await draftFromSuggestion(user.id, access.id, input, originalId);
    return `/app/${access.slug}/updates/${draft.id}`;
  });
}
