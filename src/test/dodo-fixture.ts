import { createHmac, randomUUID } from "node:crypto";

/*
 * Signed Dodo subscription events, shaped like the documented payload. Used by the unit tests and
 * by the stand-in for Dodo in the end-to-end tests, so it imports nothing from the app.
 */

export type SubscriptionFields = {
  subscription_id: string;
  customer_id: string;
  product_id: string;
  workspace_id: string;
  status: string;
  next_billing_date: Date;
  cancel_at_next_billing_date?: boolean;
};

export function subscriptionEvent(type: string, at: Date, fields: SubscriptionFields) {
  const { customer_id, workspace_id, next_billing_date, cancel_at_next_billing_date = false, ...rest } = fields;
  return {
    business_id: "bus_test",
    type,
    timestamp: at.toISOString(),
    data: {
      payload_type: "Subscription",
      ...rest,
      addons: [],
      billing: { country: "US", city: null, state: null, street: null, zipcode: null },
      brand_id: "bus_test",
      cancel_at_next_billing_date,
      cancelled_at: null,
      created_at: at.toISOString(),
      credit_entitlement_cart: [],
      currency: "USD",
      customer: { customer_id, email: "buyer@example.test", name: "Test Buyer", metadata: {}, phone_number: null },
      metadata: { workspace_id },
      meter_credit_entitlement_cart: [],
      meters: [],
      next_billing_date: next_billing_date.toISOString(),
      on_demand: false,
      payment_frequency_count: 1,
      payment_frequency_interval: "Month",
      previous_billing_date: at.toISOString(),
      quantity: 1,
      recurring_pre_tax_amount: 2900,
      subscription_period_count: 10,
      subscription_period_interval: "Year",
      tax_inclusive: false,
      trial_period_days: 0,
    },
  };
}

/** Standard Webhooks headers and body, as Dodo sends them. */
export function signDodoEvent(secret: string, payload: object, { id = `evt_${randomUUID()}`, at = new Date() } = {}) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { body, headers: { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${signature}` } };
}
