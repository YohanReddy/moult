"use server";

import { refresh, updateTag } from "next/cache";
import { actionContext } from "@/server/auth/session";
import { siteTag } from "@/server/cache-tags";
import { toResult } from "@/server/errors";
import { chooseUpdateEmail, sendTestEmail } from "@/server/services/email-publishing";
import { saveEmailSettings, type EmailSettingsInput } from "@/server/services/email-settings";
import { removeSubscriber } from "@/server/services/subscribers";

export async function saveEmailSettingsAction(slug: string, input: EmailSettingsInput) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    await saveEmailSettings(user.id, access.id, input);
    // The subscribe form and the widget show the sender name and the consent text.
    updateTag(siteTag(access.id));
    refresh();
  });
}

export async function removeSubscriberAction(slug: string, id: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    await removeSubscriber(user.id, access.id, id);
    refresh();
  });
}

export async function chooseUpdateEmailAction(slug: string, updateId: string, emailSubscribers: boolean) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    await chooseUpdateEmail(user.id, access.id, updateId, emailSubscribers);
    refresh();
  });
}

export async function sendTestEmailAction(slug: string, updateId: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(slug);
    return sendTestEmail(user.id, access.id, updateId);
  });
}
