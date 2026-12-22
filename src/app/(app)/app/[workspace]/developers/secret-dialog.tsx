"use client";

import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";

/** Shows a secret the one time it can be seen. Clicking outside does not close it by accident. */
export function SecretDialog({ title, description, label, secret, onClose }: { title: string; description: string; label: string; secret: string | null; onClose: () => void }) {
  return (
    <Dialog open={secret !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent hideClose onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader title={title} description={description} />
        <div className="flex items-center gap-1 rounded-md border bg-subtle py-1 pr-1 pl-3">
          <code className="min-w-0 flex-1 font-mono text-xs break-all" aria-label={label}>
            {secret}
          </code>
          <CopyButton value={secret ?? ""} label={label} />
        </div>
        <DialogFooter>
          <Button onClick={onClose}>I have saved it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
