import { revalidateTag } from "next/cache";
import { handleDodoWebhook } from "@/server/billing/receiver";
import { siteTag } from "@/server/cache-tags";

// A plan change shows on the public site: the custom domain and the badge depend on it.
export const POST = (request: Request) => handleDodoWebhook(request, (workspaceId) => revalidateTag(siteTag(workspaceId), { expire: 0 }));
