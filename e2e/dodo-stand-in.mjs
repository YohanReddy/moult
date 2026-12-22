/*
 * Stands in for Dodo Payments in the end-to-end tests: takes the app's real API calls, shows a
 * checkout page, and sends signed webhooks shaped like the documented ones. No real service is
 * involved. Playwright starts it beside the dev server (playwright.config.ts).
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { signDodoEvent, subscriptionEvent } from "../src/test/dodo-fixture.ts";

const { DODO_STAND_IN_PORT: port, DODO_PAYMENTS_WEBHOOK_KEY: secret, APP_URL: app } = process.env;
const origin = `http://localhost:${port}`;
const sessions = new Map();
const customers = new Map();

async function readJson(request) {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body ? JSON.parse(body) : {};
}

const page = (response, html) => {
  response.writeHead(200, { "content-type": "text/html" });
  response.end(`<!doctype html><html lang="en"><title>Dodo stand-in</title><body>${html}</body></html>`);
};
const json = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

async function sendEvent(subscription, type, change = {}) {
  Object.assign(subscription, change);
  const { body, headers } = signDodoEvent(secret, subscriptionEvent(type, new Date(), subscription));
  const answer = await fetch(`${app}/api/webhooks/dodo`, { method: "POST", body, headers });
  if (!answer.ok) throw new Error(`The app answered ${answer.status}: ${await answer.text()}`);
}

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, origin);
    const [, first, id, last] = pathname.split("/");
    if (pathname === "/health") return json(response, 200, {});

    if (request.method === "POST" && pathname === "/checkouts") {
      const session = await readJson(request);
      const sessionId = `cks_${randomUUID()}`;
      sessions.set(sessionId, session);
      return json(response, 200, { session_id: sessionId, checkout_url: `${origin}/pay/${sessionId}` });
    }
    if (first === "pay" && request.method === "GET") return page(response, `<h1>Checkout</h1><form method="post"><button>Pay now</button></form><a href="${sessions.get(id).return_url}">Leave without paying</a>`);
    if (first === "pay") {
      const session = sessions.get(id);
      const customerId = session.customer.customer_id ?? `cus_${randomUUID()}`;
      const subscription = {
        subscription_id: `sub_${randomUUID()}`,
        customer_id: customerId,
        product_id: session.product_cart[0].product_id,
        workspace_id: session.metadata.workspace_id,
        status: "active",
        next_billing_date: new Date(Date.now() + 30 * 86_400_000),
      };
      customers.set(customerId, subscription);
      response.writeHead(303, { location: `${session.return_url}&subscription_id=${subscription.subscription_id}&status=active` });
      response.end();
      // Like the real one, the webhook comes on its own, after the customer is already on the way back.
      setTimeout(() => sendEvent(subscription, "subscription.active").catch(console.error), 700);
      return;
    }

    if (request.method === "POST" && first === "customers") return json(response, 200, { link: `${origin}/portal/${id}` });
    if (first === "portal" && !last) {
      const actions = ["fail", "cancel", "renew", "expire"].map((action) => `<form method="post" action="/portal/${id}/${action}"><button>${action}</button></form>`);
      return page(response, `<h1>Customer portal</h1>${actions.join("")}`);
    }
    if (first === "portal") {
      const subscription = customers.get(id);
      if (last === "fail") await sendEvent(subscription, "subscription.on_hold", { status: "on_hold" });
      if (last === "cancel") await sendEvent(subscription, "subscription.updated", { cancel_at_next_billing_date: true });
      if (last === "renew") await sendEvent(subscription, "subscription.renewed", { status: "active", cancel_at_next_billing_date: false });
      if (last === "expire") await sendEvent(subscription, "subscription.expired", { status: "expired" });
      return page(response, "<h1>Done</h1>");
    }
    json(response, 404, { message: "Not part of the stand-in" });
  } catch (error) {
    console.error(error);
    json(response, 500, { message: String(error) });
  }
}).listen(Number(port));
