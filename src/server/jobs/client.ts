import "server-only";
import { Inngest } from "inngest";

/** Keys come from INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY; without them the SDK uses the dev server. */
export const inngest = new Inngest({ id: "moult" });
