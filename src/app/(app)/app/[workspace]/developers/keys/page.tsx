import type { Metadata } from "next";
import { plans } from "@/server/billing/plans";
import { listApiKeys } from "@/server/services/api-keys";
import { requireDeveloper } from "../access";
import { KeysManager } from "./keys-manager";

export const metadata: Metadata = { title: "API keys" };

export default async function KeysPage({ params }: PageProps<"/app/[workspace]/developers/keys">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/keys");
  const keys = await listApiKeys(user.id, access.id);
  const now = new Date();
  return (
    <KeysManager
      workspaceSlug={access.slug}
      available={plans[access.plan].features.api}
      keys={keys.map(({ id, name, prefix, scopes, expiresAt, lastUsedAt, revokedAt, createdAt, createdByName }) => ({
        id,
        name,
        prefix,
        scopes,
        createdByName,
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt?.toISOString() ?? null,
        lastUsedAt: lastUsedAt?.toISOString() ?? null,
        state: revokedAt ? "revoked" : expiresAt && expiresAt <= now ? "expired" : "active",
      }))}
    />
  );
}
