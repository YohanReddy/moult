import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell/app-shell";
import { workspace } from "../fixtures";
import { UpdatesList } from "./updates-list";

export const metadata: Metadata = { title: "Updates" };

export default function UpdatesReferencePage() {
  return (
    <AppShell workspace={workspace} active="updates">
      <UpdatesList />
    </AppShell>
  );
}
