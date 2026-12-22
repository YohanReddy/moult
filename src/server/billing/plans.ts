/*
 * The plans, their limits and their prices. This is the only place they are defined: every limit
 * check, the billing page and the pricing page read from here (D53). The price shown must match the
 * Dodo product behind DODO_PAYMENTS_PRODUCT_PRO, which is what people are charged.
 */

/** Null means no limit. */
export type Limits = { products: number | null; members: number | null; subscribers: number | null; domains: number };
export type Feature = "api" | "webhooks" | "github" | "ai" | "hideBadge";

export type Plan = {
  id: "free" | "pro";
  name: string;
  summary: string;
  /** Whole US dollars a month, before tax. */
  monthlyPrice: number;
  limits: Limits;
  features: Record<Feature, boolean>;
};
export type PlanId = Plan["id"];

export const plans: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    summary: "A complete changelog for one product.",
    monthlyPrice: 0,
    limits: { products: 1, members: 3, subscribers: 250, domains: 0 },
    features: { api: false, webhooks: false, github: false, ai: false, hideBadge: false },
  },
  pro: {
    id: "pro",
    name: "Pro",
    summary: "Your own domain, more people, and publishing from your tools.",
    monthlyPrice: 29,
    limits: { products: null, members: 10, subscribers: 5000, domains: 1 },
    features: { api: true, webhooks: true, github: true, ai: true, hideBadge: true },
  },
};

/** How long a workspace keeps its plan after a payment fails. */
export const GRACE_DAYS = 7;

const amount = (value: number | null, one: string, many: string) => (value === null ? `Unlimited ${many}` : `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`);

/** What a plan includes, in words. */
export function planIncludes({ limits, features }: Plan) {
  return [
    amount(limits.products, "product", "products"),
    amount(limits.members, "member", "members"),
    amount(limits.subscribers, "email subscriber", "email subscribers"),
    limits.domains ? "Your own domain" : "A moult.site address",
    ...(features.api ? ["REST API and CLI"] : []),
    ...(features.webhooks ? ["Webhooks"] : []),
    ...(features.github ? ["Drafts from GitHub releases and pull requests"] : []),
    ...(features.ai ? ["AI writing help"] : []),
    features.hideBadge ? "Moult badge optional" : "Moult badge on your site",
  ];
}
