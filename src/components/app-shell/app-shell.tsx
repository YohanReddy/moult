"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import {
  BarChart3,
  Boxes,
  Check,
  ChevronsUpDown,
  ExternalLink,
  FilePlus2,
  LayoutList,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/cn";

type Workspace = { name: string; site: string };

const nav = [
  { label: "Updates", icon: LayoutList, key: "updates" },
  { label: "Products", icon: Boxes, key: "products" },
  { label: "Subscribers", icon: Users, key: "subscribers" },
  { label: "Analytics", icon: BarChart3, key: "analytics" },
] as const;

export function Monogram({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-6 shrink-0 place-items-center rounded-sm bg-fg text-xs font-semibold text-canvas", className)}
    >
      {name.slice(0, 1)}
    </span>
  );
}

function WorkspaceSwitcher({ workspace }: { workspace: Workspace }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-9 w-full items-center gap-2 rounded-md px-2 text-left text-sm font-medium hover:bg-subtle data-[state=open]:bg-subtle"
        aria-label={`Workspace: ${workspace.name}. Switch workspace`}
      >
        <Monogram name={workspace.name} />
        <span className="flex-1 truncate">{workspace.name}</span>
        <ChevronsUpDown className="size-4 text-fg-subtle" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuLabel>Workspaces</DropdownMenuLabel>
        <DropdownMenuItem icon={<Monogram name={workspace.name} className="size-5" />}>
          <span className="flex items-center justify-between gap-2">
            {workspace.name} <Check className="size-4 text-accent-text" aria-hidden />
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Plus aria-hidden />}>Create workspace</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContent({
  workspace,
  active,
  onSearch,
}: {
  workspace: Workspace;
  active: string;
  onSearch: () => void;
}) {
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <WorkspaceSwitcher workspace={workspace} />
      <button
        type="button"
        onClick={onSearch}
        className="flex h-8 items-center gap-2 rounded-md border bg-surface px-2 text-sm text-fg-subtle transition-colors hover:border-border-strong hover:text-fg-muted"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search</span>
        <Kbd>⌘K</Kbd>
      </button>
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {nav.map(({ label, icon: Icon, key }) => (
          <Link
            key={key}
            href={key === "updates" ? "/dev/reference/updates" : `/dev/reference/updates#${key}`}
            aria-current={active === key ? "page" : undefined}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-muted transition-colors hover:bg-subtle hover:text-fg",
              "aria-[current=page]:bg-muted aria-[current=page]:text-fg",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-0.5">
        <Link
          href="/dev/reference/site"
          className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg"
        >
          <ExternalLink className="size-4" aria-hidden />
          <span className="flex-1 truncate">{workspace.site}</span>
        </Link>
        <Link
          href="/dev/reference/updates#settings"
          className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg"
        >
          <Settings className="size-4" aria-hidden />
          Settings
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger className="mt-2 flex h-10 items-center gap-2.5 rounded-md border-t px-2 pt-2 text-left text-sm hover:bg-subtle">
            <span aria-hidden className="grid size-6 place-items-center rounded-full bg-accent-subtle text-xs font-medium text-accent-subtle-fg">
              MO
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">Mara Okafor</span>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" className="w-56">
            <DropdownMenuItem icon={<Settings aria-hidden />}>Account settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem icon={<LogOut aria-hidden />}>Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export function AppShell({
  workspace,
  active,
  children,
}: {
  workspace: Workspace;
  active: string;
  children: ReactNode;
}) {
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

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

  const openSearch = () => {
    setMobileOpen(false);
    setCommandOpen(true);
  };

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r bg-canvas lg:block">
        <SidebarContent workspace={workspace} active={active} onSearch={openSearch} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col bg-surface lg:bg-canvas">
        <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b bg-canvas px-3 lg:hidden">
          <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <DialogPrimitive.Trigger className={buttonClasses({ variant: "ghost", size: "icon" })} aria-label="Open navigation">
              <Menu aria-hidden />
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay animate-fade-in" />
              <DialogPrimitive.Content
                aria-describedby={undefined}
                className="fixed inset-y-0 left-0 z-50 w-72 max-w-full border-r bg-canvas animate-sheet-in focus:outline-none"
              >
                <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
                <DialogPrimitive.Close
                  className={buttonClasses({ variant: "ghost", size: "icon-sm", className: "absolute top-3.5 right-3" })}
                  aria-label="Close navigation"
                >
                  <X aria-hidden />
                </DialogPrimitive.Close>
                <SidebarContent workspace={workspace} active={active} onSearch={openSearch} />
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
          <Monogram name={workspace.name} />
          <span className="flex-1 truncate text-sm font-medium">{workspace.name}</span>
          <Button variant="ghost" size="icon" aria-label="Search" onClick={openSearch}>
            <Search aria-hidden />
          </Button>
        </header>
        <main className="flex-1">{children}</main>
      </div>

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
        <CommandInput placeholder="Search updates or run a command" />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          <CommandGroup heading="Create">
            <CommandItem icon={<FilePlus2 aria-hidden />} shortcut="C" onSelect={() => setCommandOpen(false)}>
              New update
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Go to">
            {nav.map(({ label, icon: Icon, key }) => (
              <CommandItem key={key} icon={<Icon aria-hidden />} onSelect={() => setCommandOpen(false)}>
                {label}
              </CommandItem>
            ))}
            <CommandItem icon={<Settings aria-hidden />} onSelect={() => setCommandOpen(false)}>
              Settings
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}
