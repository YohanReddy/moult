"use client";

import {
  Archive,
  Copy,
  FilePlus2,
  FileText,
  LayoutList,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Field, FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { Row, Section } from "../section";

const rows = [
  { title: "Scheduled publishing", status: "Scheduled", tone: "accent" },
  { title: "Faster search on large changelogs", status: "Published", tone: "success" },
  { title: "Webhook delivery logs", status: "In review", tone: "warning" },
] as const;

export function Showcase() {
  const [commandOpen, setCommandOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([rows[1].title]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allChecked = selected.length === rows.length ? true : selected.length > 0 ? "indeterminate" : false;

  return (
    <>
      <Section id="button" title="Button">
        <Row label="Variants">
          <Button variant="primary">Publish</Button>
          <Button>Preview</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="danger">Delete update</Button>
          <Button variant="link">View changelog</Button>
        </Row>
        <Row label="Sizes">
          <Button variant="primary" size="sm">Small</Button>
          <Button variant="primary">Medium</Button>
          <Button variant="primary" size="lg">Large</Button>
          <Tooltip content="More actions">
            <Button size="icon" variant="ghost" aria-label="More actions">
              <MoreHorizontal aria-hidden />
            </Button>
          </Tooltip>
        </Row>
        <Row label="With icon">
          <Button variant="primary">
            <Plus aria-hidden /> New update
          </Button>
          <Button>
            <Copy aria-hidden /> Duplicate
          </Button>
        </Row>
        <Row label="States">
          <Button variant="primary" disabled>Disabled</Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={() => {
              setSaving(true);
              setTimeout(() => setSaving(false), 1200);
            }}
          >
            Save changes
          </Button>
          <Button loading>Loading</Button>
        </Row>
      </Section>

      <Section id="inputs" title="Inputs">
        <div className="grid gap-6 sm:grid-cols-2">
          <Field>
            <Label htmlFor="ds-title">Title</Label>
            <Input id="ds-title" defaultValue="Scheduled publishing" />
            <FieldHint>Shown as the page title and in the feed.</FieldHint>
          </Field>
          <Field>
            <Label htmlFor="ds-slug">Slug</Label>
            <Input id="ds-slug" defaultValue="scheduled publishing" aria-invalid aria-describedby="ds-slug-error" />
            <FieldError id="ds-slug-error">Use lowercase letters, numbers and hyphens only.</FieldError>
          </Field>
          <Field>
            <Label htmlFor="ds-search">Search</Label>
            <Input id="ds-search" type="search" placeholder="Search updates" />
          </Field>
          <Field>
            <Label htmlFor="ds-disabled">Workspace ID</Label>
            <Input id="ds-disabled" disabled defaultValue="ws_8f2k1m" />
          </Field>
          <Field>
            <Label htmlFor="ds-product">Product</Label>
            <Select defaultValue="api">
              <SelectTrigger id="ds-product">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="app">Web app</SelectItem>
                <SelectItem value="api">API</SelectItem>
                <SelectItem value="cli">CLI</SelectItem>
                <SelectItem value="mobile" disabled>
                  Mobile (archived)
                </SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <Label htmlFor="ds-category">Category</Label>
            <Select>
              <SelectTrigger id="ds-category">
                <SelectValue placeholder="Choose a category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="new">New</SelectItem>
                <SelectItem value="improved">Improved</SelectItem>
                <SelectItem value="fixed">Fixed</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field className="sm:col-span-2">
            <Label htmlFor="ds-summary">Summary</Label>
            <Textarea id="ds-summary" defaultValue="Pick a date and time, and Moult publishes the update and emails subscribers for you." />
          </Field>
        </div>
        <div className="flex flex-wrap gap-6 pt-2">
          <div className="flex items-center gap-2">
            <Checkbox id="ds-c1" defaultChecked />
            <Label htmlFor="ds-c1">Email subscribers</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ds-c2" />
            <Label htmlFor="ds-c2">Pin to top</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="ds-c3" disabled />
            <Label htmlFor="ds-c3" className="text-fg-faint">Unavailable</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="ds-s1" defaultChecked />
            <Label htmlFor="ds-s1">AI features</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="ds-s2" />
            <Label htmlFor="ds-s2">Show badge</Label>
          </div>
        </div>
      </Section>

      <Section id="overlays" title="Dialog, menu, command, tooltip, toast">
        <Row label="Dialog">
          <Dialog>
            <DialogTrigger asChild>
              <Button>Rename product</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader title="Rename product" description="The URL changes too. Old links redirect automatically." />
              <Field>
                <Label htmlFor="ds-rename">Name</Label>
                <Input id="ds-rename" defaultValue="API" />
              </Field>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="primary" onClick={() => toast.success("Product renamed")}>
                    Save
                  </Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <ConfirmDialog
            trigger={<Button variant="danger">Delete update</Button>}
            title="Delete “Scheduled publishing”?"
            description="It moves to trash and leaves the public site immediately. You can restore it for 30 days."
            confirmLabel="Delete update"
            onConfirm={() => { toast("Update moved to trash", { action: { label: "Undo", onClick: () => toast.success("Restored") } }); }}
          />
        </Row>
        <Row label="Dropdown">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                Actions <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Update</DropdownMenuLabel>
              <DropdownMenuItem icon={<Pencil aria-hidden />} shortcut="E">Edit</DropdownMenuItem>
              <DropdownMenuItem icon={<Copy aria-hidden />} shortcut="D">Duplicate</DropdownMenuItem>
              <DropdownMenuItem icon={<Archive aria-hidden />}>Archive</DropdownMenuItem>
              <DropdownMenuItem icon={<FileText aria-hidden />} disabled>Unpublish</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" icon={<Trash2 aria-hidden />}>Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Row>
        <Row label="Command menu">
          <Button onClick={() => setCommandOpen(true)}>
            <Search aria-hidden /> Search or jump to <Kbd>⌘K</Kbd>
          </Button>
          <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
            <CommandInput placeholder="Search or run a command" />
            <CommandList>
              <CommandEmpty>No matching commands.</CommandEmpty>
              <CommandGroup heading="Create">
                <CommandItem icon={<FilePlus2 aria-hidden />} shortcut="C" onSelect={() => setCommandOpen(false)}>
                  New update
                </CommandItem>
              </CommandGroup>
              <CommandGroup heading="Go to">
                <CommandItem icon={<LayoutList aria-hidden />} onSelect={() => setCommandOpen(false)}>
                  Updates
                </CommandItem>
                <CommandItem icon={<Settings aria-hidden />} onSelect={() => setCommandOpen(false)}>
                  Workspace settings
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </CommandDialog>
        </Row>
        <Row label="Toast">
          <Button onClick={() => toast.success("Update published", { description: "Live at halyard.moult.site" })}>
            Success
          </Button>
          <Button onClick={() => toast.error("Could not save", { description: "You are offline. Changes are kept locally." })}>
            Error
          </Button>
          <Button onClick={() => toast("Draft saved")}>Neutral</Button>
        </Row>
      </Section>

      <Section id="data" title="Table and badges">
        <Row label="Badges">
          <Badge>Draft</Badge>
          <Badge tone="warning" dot>In review</Badge>
          <Badge tone="accent" dot>Scheduled</Badge>
          <Badge tone="success" dot>Published</Badge>
          <Badge tone="outline">Archived</Badge>
          <Badge tone="danger">Failed</Badge>
          <Badge tone="outline" className="font-mono">v2.14.0</Badge>
        </Row>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all"
                  checked={allChecked}
                  onCheckedChange={(value) => setSelected(value === true ? rows.map((row) => row.title) : [])}
                />
              </TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const isSelected = selected.includes(row.title);
              return (
                <TableRow key={row.title} data-selected={isSelected}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${row.title}`}
                      checked={isSelected}
                      onCheckedChange={(value) =>
                        setSelected((current) =>
                          value === true ? [...current, row.title] : current.filter((title) => title !== row.title),
                        )
                      }
                    />
                  </TableCell>
                  <TableCell className="font-medium">{row.title}</TableCell>
                  <TableCell>
                    <Badge tone={row.tone} dot>{row.status}</Badge>
                  </TableCell>
                  <TableCell className="text-right text-fg-muted tabular-nums">Dec 18</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>

      <Section id="tabs" title="Tabs">
        <Tabs defaultValue="content">
          <TabsList>
            <TabsTrigger value="content">Content</TabsTrigger>
            <TabsTrigger value="seo">SEO</TabsTrigger>
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="disabled" disabled>Disabled</TabsTrigger>
          </TabsList>
          <TabsContent value="content" className="pt-4 text-sm text-fg-muted">Underline tabs separate sections of one page.</TabsContent>
          <TabsContent value="seo" className="pt-4 text-sm text-fg-muted">Title template and description.</TabsContent>
          <TabsContent value="history" className="pt-4 text-sm text-fg-muted">Revisions with text diffs.</TabsContent>
        </Tabs>
        <Tabs defaultValue="all">
          <TabsList variant="segmented">
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="drafts">Drafts</TabsTrigger>
            <TabsTrigger value="published">Published</TabsTrigger>
          </TabsList>
          <TabsContent value="all" className="pt-3 text-sm text-fg-muted">Segmented tabs filter one list.</TabsContent>
          <TabsContent value="drafts" className="pt-3 text-sm text-fg-muted">Only drafts.</TabsContent>
          <TabsContent value="published" className="pt-3 text-sm text-fg-muted">Only published updates.</TabsContent>
        </Tabs>
      </Section>

      <Section id="loading" title="Skeleton and empty state">
        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4" role="status" aria-busy>
            <span className="sr-only">Loading updates</span>
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex items-center gap-3">
                <Skeleton className="size-4" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-5 w-16" />
              </div>
            ))}
          </Card>
          <Card>
            <EmptyState
              icon={<FileText aria-hidden />}
              title="No updates yet"
              description="Write your first update and publish it to your changelog."
              action={
                <Button variant="primary" size="sm">
                  <Plus aria-hidden /> New update
                </Button>
              }
            />
          </Card>
        </div>
      </Section>
    </>
  );
}
