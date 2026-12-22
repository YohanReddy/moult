"use client";

import { useId, useState, type FormEvent } from "react";

type Product = { id: string; name: string };

/**
 * Everything, or a pick. The products show only once "Only these" is chosen, so the two can never
 * disagree. It is all plain HTML and CSS: a choice made before the script loads, or without one, counts.
 */
export function ProductPicker({ products, all = true, selected = [] }: { products: Product[]; all?: boolean; selected?: string[] }) {
  return (
    <fieldset className="group flex flex-col gap-2 text-base">
      <legend className="pb-1 font-medium">Send me updates about</legend>
      {[
        { value: "all", label: "Everything", checked: all },
        { value: "some", label: "Only these", checked: !all },
      ].map((option) => (
        <label key={option.value} className="flex w-fit items-center gap-2">
          <input type="radio" name="scope" value={option.value} defaultChecked={option.checked} className="size-4 accent-accent" />
          {option.label}
        </label>
      ))}
      <div className="hidden flex-wrap gap-x-5 gap-y-2 pl-6 group-has-[[value=some]:checked]:flex">
        {products.map((product) => (
          <label key={product.id} className="flex w-fit items-center gap-2">
            <input type="checkbox" name="products" value={product.id} defaultChecked={selected.includes(product.id)} className="size-4 accent-accent" />
            {product.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const siteButton = "h-10 shrink-0 rounded-md bg-accent px-4 text-base font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-60";

export function SubscribeForm({
  action,
  products,
  statement,
  privacyPolicyUrl,
  initial = null,
  pickerOpen = false,
}: {
  action: string;
  products: Product[];
  /** The consent people give by subscribing, word for word. */
  statement: string;
  privacyPolicyUrl: string | null;
  initial?: { ok: boolean; text: string } | null;
  pickerOpen?: boolean;
}) {
  const id = useId();
  const [result, setResult] = useState(initial);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    try {
      const response = await fetch(action, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          website: form.get("website"),
          products: form.get("scope") === "some" ? form.getAll("products") : [],
          source: "page",
        }),
      });
      const body = (await response.json()) as { ok: boolean; message: string };
      setResult({ ok: body.ok, text: body.message });
    } catch {
      setResult({ ok: false, text: "That didn’t go through. Check your connection and try again." });
    } finally {
      setPending(false);
    }
  }

  if (result?.ok) {
    return (
      <p role="status" className="w-fit rounded-lg bg-success-subtle px-4 py-3 text-base text-success-subtle-fg">
        {result.text}
      </p>
    );
  }
  const picker = products.length > 1 ? <ProductPicker products={products} /> : null;
  return (
    <form action={action} method="post" onSubmit={onSubmit} className="flex max-w-lg flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`${id}-email`} className="sr-only">
          Email address
        </label>
        <input
          id={`${id}-email`}
          type="email"
          name="email"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="you@company.com"
          aria-describedby={`${id}-consent`}
          aria-invalid={result && !result.ok ? true : undefined}
          className="h-10 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-fg placeholder:text-fg-subtle"
        />
        <button type="submit" disabled={pending} className={siteButton}>
          Subscribe
        </button>
      </div>
      {/* Out of sight and out of the tab order. Only bots fill it in. */}
      <div aria-hidden className="absolute -left-full h-px w-px overflow-hidden">
        <label htmlFor={`${id}-website`}>Website</label>
        <input id={`${id}-website`} type="text" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {result ? (
        <p role="alert" className="text-sm font-medium text-danger-text">
          {result.text}
        </p>
      ) : null}
      {picker && pickerOpen ? picker : null}
      {picker && !pickerOpen ? (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer text-fg-muted hover:text-fg">Choose products</summary>
          <div className="pt-3">{picker}</div>
        </details>
      ) : null}
      <p id={`${id}-consent`} className="text-sm text-fg-subtle text-pretty">
        {statement}
        {privacyPolicyUrl ? (
          <>
            {" "}
            <a href={privacyPolicyUrl} className="text-fg-muted underline underline-offset-2 hover:text-fg">
              Privacy policy
            </a>
          </>
        ) : null}
      </p>
    </form>
  );
}
