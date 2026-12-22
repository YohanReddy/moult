import { revalidateTag } from "next/cache";
import { siteTag } from "@/server/cache-tags";
import { handleApiRequest } from "@/server/api/handler";

const handle = (request: Request) => handleApiRequest(request, (workspaceId) => revalidateTag(siteTag(workspaceId), { expire: 0 }));

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT };
