import { redirect } from "next/navigation";
import { startSignIn } from "@/server/services/github";
import { requireDeveloper } from "../../access";

/** Sends an owner or admin through GitHub's sign-in, to read again which repositories they can follow. */
export async function GET(_request: Request, { params }: RouteContext<"/app/[workspace]/developers/github/refresh">) {
  const { user, access } = await requireDeveloper((await params).workspace, "/github");
  redirect(await startSignIn(user.id, access));
}
