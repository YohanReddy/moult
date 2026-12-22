"use server";

import { actionContext } from "@/server/auth/session";
import { toResult } from "@/server/errors";
import { openPortal, startCheckout } from "@/server/services/billing";

export async function startCheckoutAction(workspaceSlug: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return startCheckout(user, access);
  });
}

export async function openPortalAction(workspaceSlug: string) {
  return toResult(async () => {
    const { user, access } = await actionContext(workspaceSlug);
    return openPortal(user.id, access);
  });
}
