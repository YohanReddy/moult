/** Requests shown in the API docs. A test sends every one of them to the real handlers. */
export type Example = { query?: Record<string, string>; body?: Record<string, unknown> };

export const examples: Record<string, Example> = {
  listUpdates: { query: { status: "published", limit: "10" } },
  createUpdate: {
    body: {
      title: "Dark mode",
      summary: "Easier on the eyes at night.",
      content: "Turn it on in **Settings**.\n\n<Callout type=\"info\">\nIt follows your system by default.\n</Callout>",
      category: "features",
      tags: ["design"],
      version: "2.4.0",
    },
  },
  editUpdate: { body: { summary: "Easier on the eyes, day and night." } },
  scheduleUpdate: { body: { scheduledFor: "2030-01-15T09:00:00Z" } },
  createProduct: { body: { name: "Mobile app", description: "For iOS and Android." } },
  editProduct: { body: { description: "For iPhone, iPad and Android." } },
  createCategory: { body: { name: "Performance", color: "teal" } },
  editCategory: { body: { color: "violet" } },
  createTag: { body: { name: "api" } },
  renameTag: { body: { name: "rest-api" } },
  createCollection: { body: { name: "Spring launch", description: "Everything we shipped for the spring launch." } },
  editCollection: { body: { description: "All of the spring launch in one place." } },
  listSubscribers: { query: { status: "active" } },
  createWebhook: { body: { url: "https://hooks.example.com/moult", events: ["update.published"] } },
  editWebhook: { body: { events: ["update.published", "update.archived"] } },
};
