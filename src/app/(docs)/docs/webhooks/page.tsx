import type { Metadata } from "next";
import { Code, DocsHeader, DocsTable, Mono, Section } from "@/components/docs/parts";
import { WEBHOOK_EVENTS, webhookEvents } from "@/lib/webhook-events";
import { NODE_SAMPLE, PYTHON_SAMPLE } from "./samples";

export const metadata: Metadata = {
  title: "Webhooks",
  description: "Get a signed request when an update is created, scheduled, published or archived, and verify it came from Moult.",
};

const PAYLOAD = `{
  "type": "update.published",
  "timestamp": "2026-03-01T09:00:00.000Z",
  "data": {
    "update": {
      "id": "0b5f6a52-6f0e-4d27-9a3b-0d8a4c1f7e10",
      "title": "Dark mode",
      "slug": "dark-mode",
      "status": "published",
      "url": "https://acme.moult.site/dark-mode",
      …
    }
  }
}`;

export default function WebhookDocs() {
  return (
    <>
      <DocsHeader title="Webhooks">Moult sends a signed POST request to your server when something happens to an update. Use it to announce releases, rebuild a page or keep another system in step.</DocsHeader>

      <Section id="setup" title="Set up an endpoint">
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          <li>
            In the dashboard, open <span className="font-medium">Developers</span>, then <span className="font-medium">Webhooks</span>, and add your URL. It must use https and be reachable from the internet.
          </li>
          <li>Copy the signing secret. It is shown once; you can rotate it later.</li>
          <li>
            Press <span className="font-medium">Send test event</span>. It sends a <Mono>webhook.test</Mono> event and shows your server’s answer.
          </li>
        </ol>
      </Section>

      <Section id="events" title="Events">
        <DocsTable caption="Webhook events" head={["Event", "When"]} rows={WEBHOOK_EVENTS.map((event) => [<Mono key="event">{event}</Mono>, webhookEvents[event]])} />
        <p className="text-fg-muted">
          Update events hold the whole update, the same <Mono>Update</Mono> object the{" "}
          <a className="text-accent-text underline underline-offset-2" href="/docs/api#object-Update">
            API
          </a>{" "}
          returns. <Mono>subscriber.created</Mono> holds a <Mono>Subscriber</Mono>. Importing files does not send events.
        </p>
        <Code label="Example payload">{PAYLOAD}</Code>
      </Section>

      <Section id="verify" title="Verify the signature">
        <p>
          Anyone can send requests to your URL, so check each one. Moult follows the{" "}
          <a className="text-accent-text underline underline-offset-2" href="https://www.standardwebhooks.com">
            Standard Webhooks
          </a>{" "}
          specification, so its libraries work too.
        </p>
        <DocsTable
          caption="Webhook headers"
          head={["Header", "Holds"]}
          rows={[
            [<Mono key="h">webhook-id</Mono>, "A unique id for the event. It stays the same across retries and redeliveries."],
            [<Mono key="h">webhook-timestamp</Mono>, "When this attempt was sent, in seconds since 1970."],
            [<Mono key="h">webhook-signature</Mono>, "One or more signatures separated by spaces, each “v1,” and a base64 HMAC-SHA256. There are two while a secret is being rotated; accept either."],
          ]}
        />
        <ol className="flex list-decimal flex-col gap-1.5 pl-5">
          <li>Refuse the request if the timestamp is more than five minutes away from now.</li>
          <li>
            Join the id, the timestamp and the raw body with dots. Sign that with HMAC-SHA256, using the part of the secret after <Mono>whsec_</Mono>, base64-decoded, as the key.
          </li>
          <li>Compare with each signature in constant time. Use the body exactly as received, before parsing it.</li>
        </ol>
        <Code label="Node.js">{NODE_SAMPLE}</Code>
        <Code label="Python">{PYTHON_SAMPLE}</Code>
      </Section>

      <Section id="retries" title="Answers and retries">
        <ul className="flex list-disc flex-col gap-1.5 pl-5">
          <li>Answer with any 2xx status within 10 seconds. Do slow work after answering.</li>
          <li>Anything else, redirects included, counts as a failure. Moult tries up to 8 times over about 24 hours: at once, then after 5 seconds, 5 minutes, 30 minutes, 2 hours, 5 hours, 8 hours and 8 hours.</li>
          <li>
            The same event can arrive more than once. Remember each <Mono>webhook-id</Mono> and skip ones you have handled.
          </li>
          <li>
            Events can arrive out of order. Compare <Mono>timestamp</Mono> in the body when order matters.
          </li>
          <li>When every delivery has failed for about a day, Moult turns the endpoint off and emails the workspace’s owners and admins. Answering 410 turns it off at once.</li>
          <li>The dashboard keeps a log of deliveries for 30 days. You can send any of them again from there.</li>
        </ul>
      </Section>
    </>
  );
}
