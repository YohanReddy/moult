import type { BadgeTone } from "@/components/ui/badge";

export function endpointState(endpoint: { enabled: boolean; disabledReason: string | null; failingSince: Date | string | null }): { label: string; tone: BadgeTone } {
  if (!endpoint.enabled) return endpoint.disabledReason ? { label: "Turned off by Moult", tone: "danger" } : { label: "Off", tone: "neutral" };
  return endpoint.failingSince ? { label: "Failing", tone: "warning" } : { label: "On", tone: "success" };
}
