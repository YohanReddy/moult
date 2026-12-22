import type { Metadata } from "next";
import { Check } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { Card } from "@/components/ui/feedback";
import { GRACE_DAYS, planIncludes, plans } from "@/server/billing/plans";

export const metadata: Metadata = { title: "Pricing", description: "Moult is free for one product. Pro adds your own domain, more people, and publishing from your tools.", alternates: { canonical: "/pricing" } };

const questions = [
  { q: "What happens if I go back to Free?", a: "Nothing is deleted. Your changelog stays online at its Moult address. Products, members and subscribers past the Free limits are kept but read-only, and everything comes back when you upgrade again." },
  { q: "What if a payment fails?", a: `Pro stays on for ${GRACE_DAYS} days while you fix it, and we email the owner of the workspace.` },
  { q: "Who charges my card?", a: "Dodo Payments sells Moult on our behalf. They handle the payment, taxes and invoices, and their name is on your statement." },
  { q: "Is the price per person?", a: "No. It is one price per workspace." },
];

export default function PricingPage() {
  return (
    <div className="mx-auto flex max-w-site flex-col gap-14 px-4 py-16 sm:px-8 sm:py-20">
      <div className="flex max-w-prose flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">Pricing</h1>
        <p className="text-lg text-fg-muted text-pretty">Start free. Upgrade when you want your own domain or need more room.</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        {Object.values(plans).map((plan) => (
          <Card key={plan.id} className="flex flex-col gap-6 p-6 sm:p-8">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold">{plan.name}</h2>
              <p className="text-base text-fg-muted">{plan.summary}</p>
            </div>
            <p className="text-base text-fg-muted">
              <span className="text-3xl font-semibold tracking-tight text-fg tabular-nums">${plan.monthlyPrice}</span> {plan.monthlyPrice ? "a month, plus tax" : "forever"}
            </p>
            <ul className="flex flex-col gap-2.5 text-base">
              {planIncludes(plan).map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  {item}
                </li>
              ))}
            </ul>
            <Link href="/sign-up" className={buttonClasses({ variant: plan.monthlyPrice ? "primary" : "secondary", size: "lg", className: "mt-auto justify-center" })}>
              {plan.monthlyPrice ? `Start free, then upgrade` : "Start free"}
            </Link>
          </Card>
        ))}
      </div>
      <section aria-labelledby="questions" className="flex flex-col gap-6">
        <h2 id="questions" className="text-xl font-semibold tracking-tight">
          Questions
        </h2>
        <dl className="grid gap-x-10 gap-y-7 md:grid-cols-2">
          {questions.map(({ q, a }) => (
            <div key={q} className="flex flex-col gap-1.5">
              <dt className="text-md font-medium">{q}</dt>
              <dd className="text-base text-fg-muted text-pretty">{a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
