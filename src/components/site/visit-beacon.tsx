"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { sendVisit } from "@/lib/beacon";

let last: string | null = null;

/** Counts page views, including the ones that happen without a page load. No cookies, nothing stored (D57). */
export function VisitBeacon({ endpoint, basePath }: { endpoint: string; basePath: string }) {
  const pathname = usePathname();
  useEffect(() => {
    const { pathname: path } = window.location;
    // Effects can run twice for one view. The path alone tells: a new load starts from nothing.
    if (path === last) return;
    // Where the reader came from belongs to the first page only.
    const referrer = last === null && document.referrer ? document.referrer : undefined;
    last = path;
    sendVisit(endpoint, { type: "page_view", path: path.slice(basePath.length) || "/", referrer });
  }, [pathname, endpoint, basePath]);
  return null;
}
