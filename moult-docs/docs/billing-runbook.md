# Billing runbook

Dodo Payments is the merchant of record: it charges the customer, handles sales tax and sends invoices. Moult creates checkouts and listens. Decisions are in D53 to D56.

## How it works
1. The workspace owner chooses Upgrade in Settings, Billing. Moult creates a checkout session and sends them to Dodo.
2. Dodo calls `<APP_URL>/api/webhooks/dodo`. The signature is checked over the raw body, the event id is stored so a repeat does nothing, and the subscription row is written in the same transaction.
3. The plan is read from that row on every check. Coming back from checkout never changes a plan.

| Dodo status | Access |
|---|---|
| `active` | Pro until the period ends plus 7 days, or exactly to the period end when it is set to cancel |
| `past_due`, `on_hold` | Pro for 7 days from the first failure. The owner gets one email |
| `cancelled` | Until the end of the paid period, when that was the arrangement |
| `paused`, `expired`, `failed`, `pending` | None |

A job every 15 minutes (`end-lapsed-plans`) ends access whose time ran out. Nothing is deleted on a downgrade: extras become read-only.

## Set up test mode
1. In the Dodo dashboard, in **test mode**, create a monthly subscription product. Its price must equal `monthlyPrice` in `src/server/billing/plans.ts`, which is what the pricing page shows.
2. Create an API key (starts with `dodo_test_`).
3. Add a webhook endpoint at `<APP_URL>/api/webhooks/dodo` with every `subscription.*` event. Copy its signing secret.
4. Set these, then restart. The app refuses to start with only some of them:

| Variable | Value |
|---|---|
| `DODO_PAYMENTS_API_KEY` | The API key |
| `DODO_PAYMENTS_WEBHOOK_KEY` | The webhook signing secret |
| `DODO_PAYMENTS_PRODUCT_PRO` | The product id (starts with `pdt_`) |
| `DODO_PAYMENTS_ENVIRONMENT` | `test_mode` |

Dodo must be able to reach the address, so test against a deployed preview or a tunnel, not `localhost`.

## Go live
Keys, products and webhooks do not carry over from test mode. Everything is created again.

- [ ] Dodo has verified the business and the payout account
- [ ] In test mode, against a deployed Moult: buy, let a renewal fail, fix the card in the portal, cancel, and see the plan end
- [ ] Prices and limits in `plans.ts` are the ones you want to sell
- [ ] The live product exists, with the same price as `plans.ts`
- [ ] The live webhook endpoint exists, with every `subscription.*` event
- [ ] All four variables are set to their live values, in Production only. `DODO_PAYMENTS_ENVIRONMENT=live_mode`
- [ ] Settings, Billing no longer shows the test mode notice
- [ ] One real purchase, then a cancel and a refund from the Dodo dashboard

## Reconcile
Dodo is the source of truth for money, the `subscriptions` table for access. To compare, list active subscriptions in the Dodo dashboard and run:

```sql
select w.slug, s.status, s.dodo_subscription_id, s.current_period_end, s.access_until, s.last_event_at
from subscriptions s join workspaces w on w.id = s.workspace_id
order by s.last_event_at desc;
```

- **Paid, but still on Free.** Find the event in Dodo's webhook log. If it failed, fix the cause below and resend it from there. Resending is always safe.
- **Row differs from Dodo.** Resend the newest `subscription.*` event. Events older than the last one applied are ignored, so order does not matter.
- **Never edit the row by hand.** The webhook is its only writer.

| Dodo's log shows | Cause |
|---|---|
| 401 | The signing secret is wrong, or belongs to the other mode |
| 404 | `DODO_PAYMENTS_WEBHOOK_KEY` is not set on that deployment |
| 429 | Too many failed signatures from one address. Fix the secret and wait a minute |
| 500 | Often a subscription for a product other than `DODO_PAYMENTS_PRODUCT_PRO`. The server log names it |

## Refunds and disputes
Refund in the Dodo dashboard. A refund alone does not end access; cancel the subscription as well.
