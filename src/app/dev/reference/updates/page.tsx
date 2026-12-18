import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell/app-shell";
import { workspace } from "../fixtures";
import { UpdatesList } from "./updates-list";

export const metadata: Metadata = { title: "Updates" };

export default function UpdatesReferencePage() {
  return (
    <AppShell
      workspace={workspace}
      workspaces={[workspace]}
      user={{ name: "Mara Okafor", email: "mara@halyard.example" }}
      nav={[
        { key: "updates", label: "Updates", href: "/dev/reference/updates" },
        { key: "settings", label: "Settings", href: "/dev/design" },
      ]}
      active="updates"
      site={{ label: workspace.site, href: "/dev/reference/site" }}
    >
      <UpdatesList />
    </AppShell>
  );
}
