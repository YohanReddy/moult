"use client";

import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldHint, Input, Label } from "@/components/ui/field";
import { slugify, workspaceSlugProblem } from "@/lib/slug";
import { checkSlugAction, createWorkspaceAction, type CreateWorkspaceState } from "../actions";

const colorModes = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match visitor" },
] as const;

export function OnboardingForm({ sitesDomain }: { sitesDomain: string }) {
  const [state, action, pending] = useActionState<CreateWorkspaceState, FormData>(createWorkspaceAction, {});
  const [name, setName] = useState(state.values?.name ?? "");
  const [slug, setSlug] = useState(state.values?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(state.values?.slug));
  const [slugStatus, setSlugStatus] = useState<{ slug: string; problem: string | null } | null>(null);
  const effectiveSlug = slugEdited ? slug : slugify(name, 40);
  const localProblem = effectiveSlug ? workspaceSlugProblem(effectiveSlug) : null;

  useEffect(() => {
    if (!effectiveSlug || localProblem) return;
    const timer = setTimeout(async () => {
      const problem = await checkSlugAction(effectiveSlug);
      setSlugStatus({ slug: effectiveSlug, problem });
    }, 300);
    return () => clearTimeout(timer);
  }, [effectiveSlug, localProblem]);

  const remoteProblem = slugStatus?.slug === effectiveSlug ? slugStatus.problem : null;
  const slugError = (state.field === "slug" ? state.error : null) ?? localProblem ?? remoteProblem;
  const available = !localProblem && slugStatus?.slug === effectiveSlug && slugStatus.problem === null;

  return (
    <form action={action} className="flex flex-col gap-5 rounded-lg border bg-surface p-5">
      <Field>
        <Label htmlFor="name">Company or team name</Label>
        <Input id="name" name="name" required maxLength={60} autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      </Field>
      <Field>
        <Label htmlFor="productName">Product name</Label>
        <Input id="productName" name="productName" required maxLength={60} defaultValue={state.values?.productName} aria-describedby="product-hint" />
        <FieldHint id="product-hint">The first product your changelog covers. Add more later.</FieldHint>
      </Field>
      <Field>
        <Label htmlFor="slug">Changelog address</Label>
        <div className="flex items-stretch overflow-hidden rounded-md border bg-surface focus-within:ring-2 focus-within:ring-ring has-[input[aria-invalid=true]]:border-danger">
          <input
            id="slug"
            name="slug"
            required
            maxLength={40}
            value={effectiveSlug}
            onChange={(event) => {
              setSlugEdited(true);
              setSlug(event.target.value.toLowerCase());
            }}
            aria-invalid={slugError ? true : undefined}
            aria-describedby="slug-status"
            className="h-9 min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
            spellCheck={false}
            autoCapitalize="off"
          />
          <span className="flex items-center border-l bg-subtle px-3 text-sm text-fg-muted">.{sitesDomain}</span>
        </div>
        {slugError ? (
          <FieldError id="slug-status">{slugError}</FieldError>
        ) : (
          <FieldHint id="slug-status" aria-live="polite">
            {available ? "Available." : "Lowercase letters, numbers and hyphens."}
          </FieldHint>
        )}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Public site appearance</legend>
        <div className="grid grid-cols-3 gap-2">
          {colorModes.map((mode) => (
            <label
              key={mode.value}
              className="flex h-9 cursor-pointer items-center justify-center rounded-md border text-sm text-fg-muted has-checked:border-accent has-checked:bg-accent-subtle has-checked:text-accent-subtle-fg has-focus-visible:ring-2 has-focus-visible:ring-ring"
            >
              <input type="radio" name="colorMode" value={mode.value} defaultChecked={(state.values?.colorMode ?? "light") === mode.value} className="sr-only" />
              {mode.label}
            </label>
          ))}
        </div>
      </fieldset>
      {state.error && state.field !== "slug" ? <FieldError role="alert">{state.error}</FieldError> : null}
      <Button type="submit" variant="primary" loading={pending}>
        Create workspace
      </Button>
    </form>
  );
}
