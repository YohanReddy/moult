"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import {
  ChartLine,
  Check,
  ChevronsUpDown,
  Code,
  ExternalLink,
  FilePlus2,
  LayoutList,
  Library,
  LogOut,
  Globe,
  Menu,
  Package,
  Paintbrush,
  Plus,
  ScrollText,
  Search,
  Settings,
  Shapes,
  Sparkles,
  Tags,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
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
import { CommandRegistry, type PageCommands } from "./page-commands";

const icons = {
  updates: LayoutList,
  products: Package,
  categories: Shapes,
  tags: Tags,
  collections: Library,
  analytics: ChartLine,
  subscribers: Users,
  audit: ScrollText,
  appearance: Paintbrush,
  domains: Globe,
  developers: Code,
  settings: Settings,
} as const;

/** Sidebar order. A group with nothing in it for this role is left out. */
const groups: { label: string; keys: (keyof typeof icons)[] }[] = [
  { label: "Content", keys: ["updates", "collections", "products", "categories", "tags"] },
  { label: "Audience", keys: ["subscribers", "analytics"] },
  { label: "Site", keys: ["appearance", "domains"] },
  { label: "Workspace", keys: ["developers", "audit", "settings"] },
];

export type ShellNavItem = { key: keyof typeof icons; label: string; href: string };

export type AppShellProps = {
  workspace: { name: string; slug: string };
  workspaces: { name: string; slug: string }[];
  user: { name: string; email: string };
  nav: ShellNavItem[];
  /** Defaults to the nav item whose href starts the current path. */
  active?: ShellNavItem["key"];
  site: { label: string; href: string };
  /** Server action that creates a draft and redirects to it. Omitted for read-only roles. */
  newUpdate?: () => Promise<void>;
  signOut?: () => Promise<void>;
  children: ReactNode;
};

export function Monogram({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-6 shrink-0 place-items-center rounded-sm bg-fg text-xs font-semibold text-canvas", className)}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function WorkspaceSwitcher({ workspace, workspaces }: Pick<AppShellProps, "workspace" | "workspaces">) {
  const router = useRouter();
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
        {workspaces.map((item) => (
          <DropdownMenuItem
            key={item.slug}
            icon={<Monogram name={item.name} className="size-5" />}
            onSelect={() => router.push(`/app/${item.slug}/updates`)}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate">{item.name}</span>
              {item.slug === workspace.slug ? <Check className="size-4 text-accent-text" aria-label="Current" /> : null}
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem icon={<Plus aria-hidden />} onSelect={() => router.push("/app/new")}>
          Create workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SidebarContent({
  onSearch,
  close,
  ...props
}: Omit<AppShellProps, "children"> & { onSearch: () => void; close?: ReactNode }) {
  const { workspace, workspaces, user, nav, site, signOut } = props;
  const pathname = usePathname();
  const id = useId();
  const active = props.active ?? nav.find((item) => pathname.startsWith(item.href))?.key;
  const [signingOut, startSignOut] = useTransition();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <WorkspaceSwitcher workspace={workspace} workspaces={workspaces} />
        </div>
        {close}
      </div>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-8 items-center gap-2 rounded-md border bg-surface px-2 text-sm text-fg-subtle transition-colors hover:border-border-strong hover:text-fg-muted"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search</span>
        <Kbd>⌘K</Kbd>
      </button>
      <nav aria-label="Main" className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-1">
        {groups.map((group) => {
          const items = group.keys.flatMap((key) => nav.filter((item) => item.key === key));
          if (!items.length) return null;
          const headingId = `${id}-${group.label}`;
          return (
            <div key={group.label} className="flex flex-col gap-0.5">
              <p id={headingId} className="px-2 pb-1 text-xs font-medium text-fg-subtle">
                {group.label}
              </p>
              <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
                {items.map(({ label, key, href }) => {
                  const Icon = icons[key];
                  return (
                    <li key={key}>
                      <Link
                        href={href}
                        aria-current={active === key ? "page" : undefined}
                        className={cn(
                          "flex h-7 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-muted transition-colors hover:bg-subtle hover:text-fg",
                          "aria-[current=page]:bg-muted aria-[current=page]:text-fg",
                        )}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden />
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="flex flex-col gap-0.5">
        <a
          href={site.href}
          target="_blank"
          rel="noreferrer"
          className="flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg"
        >
          <ExternalLink className="size-4 shrink-0" aria-hidden />
          <span className="flex-1 truncate">{site.label}</span>
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <DropdownMenu>
          <DropdownMenuTrigger className="mt-2 flex h-10 items-center gap-2.5 rounded-md border-t px-2 pt-2 text-left text-sm hover:bg-subtle">
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-subtle text-xs font-medium text-accent-subtle-fg">
              {initials(user.name)}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{user.name}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" className="w-56">
            <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
            {signOut ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem icon={<LogOut aria-hidden />} disabled={signingOut} onSelect={() => startSignOut(signOut)}>
                  Sign out
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

export function AppShell({ children, ...props }: AppShellProps) {
  const router = useRouter();
  const [commandOpen, setCommandOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pageCommands, setPageCommands] = useState<PageCommands | null>(null);
  const [creating, startCreating] = useTransition();
  const { workspace, workspaces, nav, site, newUpdate } = props;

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

  const run = (fn: () => void) => () => {
    setCommandOpen(false);
    fn();
  };

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r bg-canvas lg:block">
        <SidebarContent {...props} onSearch={openSearch} />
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
                <SidebarContent
                  {...props}
                  onSearch={openSearch}
                  close={
                    <DialogPrimitive.Close className={buttonClasses({ variant: "ghost", size: "icon" })} aria-label="Close navigation">
                      <X aria-hidden />
                    </DialogPrimitive.Close>
                  }
                />
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
          <Monogram name={workspace.name} />
          <span className="flex-1 truncate text-sm font-medium">{workspace.name}</span>
          <Button variant="ghost" size="icon" aria-label="Search" onClick={openSearch}>
            <Search aria-hidden />
          </Button>
        </header>
        <main className="flex-1">
          <CommandRegistry value={setPageCommands}>{children}</CommandRegistry>
        </main>
      </div>

      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen}>
        <CommandInput placeholder="Search pages or run a command" />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          {newUpdate ? (
            <CommandGroup heading="Create">
              <CommandItem icon={<FilePlus2 aria-hidden />} disabled={creating} onSelect={run(() => startCreating(newUpdate))}>
                New update
              </CommandItem>
            </CommandGroup>
          ) : null}
          {pageCommands ? (
            <CommandGroup heading={pageCommands.heading}>
              {pageCommands.commands.map((command) => (
                <CommandItem key={command.label} icon={<Sparkles aria-hidden />} onSelect={run(command.run)}>
                  {command.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          <CommandGroup heading="Go to">
            {nav.map(({ label, key, href }) => {
              const Icon = icons[key];
              return (
                <CommandItem key={key} icon={<Icon aria-hidden />} onSelect={run(() => router.push(href))}>
                  {label}
                </CommandItem>
              );
            })}
            <CommandItem icon={<ExternalLink aria-hidden />} onSelect={run(() => window.open(site.href, "_blank", "noreferrer"))}>
              View public changelog
            </CommandItem>
          </CommandGroup>
          {workspaces.length > 1 ? (
            <CommandGroup heading="Switch workspace">
              {workspaces
                .filter((item) => item.slug !== workspace.slug)
                .map((item) => (
                  <CommandItem
                    key={item.slug}
                    value={`workspace ${item.name}`}
                    icon={<Monogram name={item.name} className="size-4" />}
                    onSelect={run(() => router.push(`/app/${item.slug}/updates`))}
                  >
                    {item.name}
                  </CommandItem>
                ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </div>
  );
}
