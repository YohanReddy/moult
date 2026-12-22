/** Events the app sends to the job runner. Payloads carry ids only, never content. */
export type JobEvents = {
  "update/scheduled": { workspaceId: string; updateId: string; scheduledFor: string };
  "webhook/created": { workspaceId: string; deliveryId: string };
  "email/send-created": { workspaceId: string; sendId: string };
  "domain/added": { workspaceId: string; domainId: string };
};

export type JobEvent = { [K in keyof JobEvents]: { name: K; data: JobEvents[K] } }[keyof JobEvents];
