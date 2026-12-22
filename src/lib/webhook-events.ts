/** Events a webhook endpoint can subscribe to. */
export const webhookEvents = {
  "update.created": "An update was created, from the dashboard, the API or an integration.",
  "update.updated":
    "An update's content, details or status changed in a way no other event covers, including unpublishing. Edits within a minute arrive as one event with the latest state.",
  "update.published": "An update went live for the first time or was published again after being unpublished.",
  "update.scheduled": "An update was scheduled or its time changed.",
  "update.archived": "An update was archived or moved to trash. It is no longer on the site.",
  "subscriber.created": "Someone confirmed their subscription.",
} as const;

export type WebhookEvent = keyof typeof webhookEvents;
export const WEBHOOK_EVENTS = Object.keys(webhookEvents) as [WebhookEvent, ...WebhookEvent[]];

export type UpdateEvent = Extract<WebhookEvent, `update.${string}`>;

/** Sent by the "Send test event" button. Not something to subscribe to. */
export const TEST_EVENT = "webhook.test";
