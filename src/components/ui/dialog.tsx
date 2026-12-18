"use client";

import { AlertDialog as AlertPrimitive, Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button, buttonClasses, type ButtonVariant } from "./button";

const overlay = "fixed inset-0 z-50 bg-overlay animate-fade-in";
const panel =
  "fixed inset-x-4 top-1/2 z-50 mx-auto flex max-w-md -translate-y-1/2 flex-col gap-4 " +
  "rounded-lg border bg-surface p-5 shadow-popover animate-pop-in focus:outline-none";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  children,
  hideClose = false,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { hideClose?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlay} />
      <DialogPrimitive.Content className={cn(panel, className)} {...props}>
        {children}
        {hideClose ? null : (
          <DialogPrimitive.Close
            className={buttonClasses({ variant: "ghost", size: "icon-sm", className: "absolute top-3 right-3" })}
          >
            <X aria-hidden />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 pr-8">
      <DialogPrimitive.Title className="text-base font-semibold text-fg">{title}</DialogPrimitive.Title>
      {description ? (
        <DialogPrimitive.Description className="text-sm text-fg-muted">{description}</DialogPrimitive.Description>
      ) : null}
    </div>
  );
}

export function DialogFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

type ConfirmDialogProps = {
  /** Uncontrolled use: the element that opens the dialog. Controlled use passes open and onOpenChange. */
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel: string;
  confirmVariant?: ButtonVariant;
  /** May return a promise: the dialog stays open, with the button busy, until it settles. */
  onConfirm: () => void | Promise<void>;
};

/** Confirmation for destructive actions. The confirm button names the action ("Delete update"). */
export function ConfirmDialog({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  confirmVariant = "danger",
  onConfirm,
}: ConfirmDialogProps) {
  const [innerOpen, setInnerOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const isOpen = open ?? innerOpen;
  const setOpen = (value: boolean) => {
    if (pending) return;
    setInnerOpen(value);
    onOpenChange?.(value);
  };
  return (
    <AlertPrimitive.Root open={isOpen} onOpenChange={setOpen}>
      {trigger ? <AlertPrimitive.Trigger asChild>{trigger}</AlertPrimitive.Trigger> : null}
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className={overlay} />
        <AlertPrimitive.Content className={panel}>
          <div className="flex flex-col gap-1">
            <AlertPrimitive.Title className="text-base font-semibold text-fg">{title}</AlertPrimitive.Title>
            <AlertPrimitive.Description className="text-sm text-fg-muted">{description}</AlertPrimitive.Description>
          </div>
          <DialogFooter>
            <AlertPrimitive.Cancel className={buttonClasses({ variant: "secondary" })} disabled={pending}>
              Cancel
            </AlertPrimitive.Cancel>
            <Button
              variant={confirmVariant}
              loading={pending}
              onClick={async () => {
                setPending(true);
                try {
                  await onConfirm();
                } finally {
                  setPending(false);
                  setInnerOpen(false);
                  onOpenChange?.(false);
                }
              }}
            >
              {confirmLabel}
            </Button>
          </DialogFooter>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  );
}
