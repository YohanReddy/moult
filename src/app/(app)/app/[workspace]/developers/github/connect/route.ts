import { redirect } from "next/navigation";
import { startInstall } from "@/server/services/github";
import { requireDeveloper } from "../../access";

/** Sends an owner or admin to GitHub to install the app. */
export async function GET(_request: Request, { params }: RouteContext<"/app/[workspace]/developers/github/connect">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/github");
  redirect(await startInstall(user.id, access));
}
