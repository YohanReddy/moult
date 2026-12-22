import "server-only";
import { selectLockedProductIds, selectPlan, selectUsage } from "@/server/db/queries/billing";
import { billingEnabled } from "@/server/db/queries/plan";
import { AppError } from "@/server/errors";
import { plans, type Feature } from "./plans";

/** What a workspace may use, read from its subscription. Never from anything the client says. */
export async function getEntitlements(workspaceId: string) {
  return plans[await selectPlan(workspaceId)];
}

type CountedAction = "create_product" | "invite_member" | "join_workspace" | "add_subscriber" | "add_domain";
export type GatedAction = CountedAction | Feature;

const upgrade = "The owner can upgrade in Settings, under Billing.";
const FEATURES: Record<Feature, string> = {
  api: "The API needs the Pro plan.",
  webhooks: "Webhooks need the Pro plan.",
  github: "The GitHub integration needs the Pro plan.",
  ai: "AI features need the Pro plan.",
  hideBadge: "Hiding the Moult badge needs the Pro plan.",
};

const isFeature = (action: GatedAction): action is Feature => action in FEATURES;
const refuse = (message: string) => new AppError("forbidden", message);

/**
 * Throws, with a message people can act on, when a workspace's plan does not cover an action.
 * `adding` is how many at once. Two requests at the same instant can both pass a count; whatever
 * ends up over the limit is read-only at once, so nothing is gained by it.
 */
export async function assertWithinPlan(action: GatedAction, workspaceId: string, adding = 1) {
  if (!billingEnabled) return;
  const plan = await getEntitlements(workspaceId);
  if (isFeature(action)) {
    if (!plan.features[action]) throw refuse(`${FEATURES[action]} ${upgrade}`);
    return;
  }
  const usage = await selectUsage(workspaceId);
  const more = plan.id === "free" ? ` ${upgrade}` : "";
  const over = (limit: number | null, used: number) => limit !== null && used + adding > limit;
  switch (action) {
    case "create_product":
      if (over(plan.limits.products, usage.products)) throw refuse(`The ${plan.name} plan includes ${plan.limits.products} active ${plan.limits.products === 1 ? "product" : "products"}.${more}`);
      return;
    case "invite_member":
      if (over(plan.limits.members, usage.members + usage.invitations)) throw refuse(`The ${plan.name} plan includes ${plan.limits.members} members, counting open invitations.${more}`);
      return;
    case "join_workspace":
      if (over(plan.limits.members, usage.members)) throw refuse("This workspace has no free seats. Ask its owner to make room, then open the invitation again.");
      return;
    case "add_subscriber":
      if (over(plan.limits.subscribers, usage.subscribers)) throw refuse(`The ${plan.name} plan includes ${plan.limits.subscribers} subscribers.${more}`);
      return;
    case "add_domain":
      if (over(plan.limits.domains, usage.domains)) throw refuse(plan.limits.domains ? "A site has one custom domain." : `Custom domains need the Pro plan. ${upgrade}`);
  }
}

/** Refuses changes to a product past the plan's limit, and to what is in it. */
export async function assertProductWritable(workspaceId: string, productId: string) {
  if ((await selectLockedProductIds(workspaceId)).includes(productId)) {
    throw refuse(`This product is read-only: the Free plan includes ${plans.free.limits.products} active product. Archive it, make it the default, or upgrade in Settings, under Billing.`);
  }
}
