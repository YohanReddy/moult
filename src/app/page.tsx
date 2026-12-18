import { redirect } from "next/navigation";

// The marketing site arrives in Phase 6. Until then the root opens the dashboard.
export default function Home() {
  redirect("/app");
}
