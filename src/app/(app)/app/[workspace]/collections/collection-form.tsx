"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { slugify } from "@/lib/slug";

export type CollectionValues = { name: string; slug: string; description: string };

/** Name, slug and description, shared by the create dialog and the collection page. */
export function CollectionForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: CollectionValues | null;
  submitLabel: string;
  onSubmit: (values: CollectionValues) => Promise<{ message: string; field?: string } | null>;
  onCancel?: () => void;
}) {
  const [values, setValues] = useState<CollectionValues>(initial ?? { name: "", slug: "", description: "" });
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(await onSubmit(values));
    setPending(false);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field>
        <Label htmlFor="collection-name">Name</Label>
        <Input
          id="collection-name"
          value={values.name}
          required
          maxLength={80}
          aria-invalid={error?.field === "name" ? true : undefined}
          onChange={(event) => {
            const name = event.target.value;
            setValues((current) => ({ ...current, name, slug: slugTouched ? current.slug : slugify(name, 60) }));
          }}
        />
        {error?.field === "name" ? <FieldError>{error.message}</FieldError> : null}
      </Field>
      <Field>
        <Label htmlFor="collection-slug">Slug</Label>
        <Input
          id="collection-slug"
          value={values.slug}
          required
          maxLength={60}
          spellCheck={false}
          autoCapitalize="off"
          className="font-mono text-sm"
          aria-invalid={error?.field === "slug" ? true : undefined}
          aria-describedby="collection-slug-hint"
          onChange={(event) => {
            setSlugTouched(true);
            setValues((current) => ({ ...current, slug: event.target.value.toLowerCase() }));
          }}
        />
        {error?.field === "slug" ? (
          <FieldError id="collection-slug-hint">{error.message}</FieldError>
        ) : (
          <FieldHint id="collection-slug-hint">Lowercase letters, numbers and hyphens.</FieldHint>
        )}
      </Field>
      <Field>
        <Label htmlFor="collection-description">Description</Label>
        <Textarea
          id="collection-description"
          rows={3}
          maxLength={400}
          value={values.description}
          onChange={(event) => setValues((current) => ({ ...current, description: event.target.value }))}
        />
      </Field>
      {error && error.field !== "name" && error.field !== "slug" ? <FieldError role="alert">{error.message}</FieldError> : null}
      <DialogFooter>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" variant="primary" loading={pending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
