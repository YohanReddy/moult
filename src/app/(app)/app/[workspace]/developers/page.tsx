import { redirect } from "next/navigation";

export default async function DevelopersPage({ params }: PageProps<"/app/[workspace]/developers">) {
  redirect(`/app/${(await params).workspace}/developers/keys`);
}
