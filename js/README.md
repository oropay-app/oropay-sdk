# oropay — Node.js / TypeScript

Client for the [OroPay Merchant API](https://oropay.app/merchant/en): crypto invoices for Telegram bots and websites, signed webhooks, subscriptions, payouts and refunds. Zero dependencies, Node.js 18+, ESM + CommonJS, TypeScript types included.

[Docs](https://oropay.app/merchant/en) · [Guide: accept USDT in a Telegram bot](https://oropay.app/guides/accept-usdt-telegram-bot) · [Документация на русском](https://oropay.app/merchant)

Accept crypto in a Telegram bot or on a website in 10 minutes. Buyers pay from their OroPay wallet in Telegram or by a transfer from any wallet or exchange; funds land on the shop owner's balance.

## Install

```bash
npm i oropay
```

No npm? Download a single file and put it next to your code:
[`oropay.cjs`](https://oropay.app/merchant/sdk/oropay.cjs) (CommonJS) or [`oropay.mjs`](https://oropay.app/merchant/sdk/oropay.mjs) (ESM). No dependencies.

## 10-minute quick start

1. **Keys.** In the OroPay bot: "Shop" → create an app. Save the **API key** (`cxc_…`) and the **webhook secret** — each is shown once. Keep the key on the server.
2. **Invoice.**

   ```js
   import { OroPay } from "oropay";

   const oropay = new OroPay({ apiKey: process.env.OROPAY_API_KEY });

   const invoice = await oropay.createInvoice({
     amount: "5.00",            // order amount, as a string
     currency: "USD",           // USD, EUR, RUB, UAH
     orderId: "order-1001",     // your order number = idempotency key
     description: "T-shirt, size M",
     test: true,                // test invoice, no real money
   });

   // Bot: a button to invoice.payUrl (pay in Telegram).
   // Website: redirect to invoice.checkoutUrl (hosted page: QR, any wallet, back to returnUrl).
   ```

3. **Webhook** — learn about the payment and deliver the order:

   ```js
   import express from "express";
   import { verifyWebhook } from "oropay";

   const app = express();
   // The body must stay raw: the signature covers the exact bytes.
   app.post("/oropay/webhook", express.raw({ type: "application/json" }), (req, res) => {
     let event;
     try {
       event = verifyWebhook(req.body, req.headers, process.env.OROPAY_WEBHOOK_SECRET);
     } catch {
       return res.sendStatus(401); // bad signature or older than 5 minutes
     }
     if (event.event === "invoice.paid") {
       const inv = event.invoice;
       // inv.test === true — a test payment: never ship goods for it in production.
       // Deliver order inv.orderId unless already delivered (an event may arrive twice).
     }
     res.sendStatus(200);
   });
   app.listen(3000);
   ```

4. **Try it.** Open the test invoice's `checkoutUrl` and press "Pay (test)" — you get a regular `invoice.paid` with `"test": true`. Then drop `test: true` and accept real payments.

Ready-made examples (grammY bot, Express website, aiogram, PHP): [`examples.zip`](https://oropay.app/merchant/sdk/examples.zip).

## Good to know

- **Webhook URL** must be `https://` with a public host name: `localhost` and private addresses are rejected. For development use a tunnel (`cloudflared tunnel --url http://localhost:3000`, ngrok) and pass it as the invoice `callbackUrl` or set it in the dashboard. Without a webhook, poll `getInvoice(code)`.
- **orderId** is the idempotency key: the same `orderId` and amount returns the same invoice; a different amount or an expired invoice → 409. Generate it once and store it; after expiry use a new one (`1001-2`).
- **Fees** come from the invoice (`feePercent`, `feeAmount`) — don't hard-code 0.75%: new shops pay 0% for 30 days (60 with a promo code), and then `feePercent` is `"0"`.
- **Test invoices** carry `test: true` in the API and in webhooks. They can only be paid on `checkoutUrl` ("Pay (test)"), not in Telegram.
- **Webhook retries.** Failed deliveries are retried (1, 2, 4… minutes, up to 12 attempts). Be idempotent: `invoice.paid` by `invoice.code`, `invoice.refunded` by `refund.refundId`, subscriptions by the event `id`.

## Methods

| API | Method | Returns |
|---|---|---|
| `POST /invoice` | `createInvoice(params)` | `Invoice` |
| `GET /invoice/{code}` | `getInvoice(code)` | `Invoice` |
| `POST /invoice/{code}/cancel` | `cancelInvoice(code)` | `Invoice` |
| `GET /invoices` | `listInvoices({ limit, status, cursor })` | `{ invoices, nextCursor }` |
| `GET /networks` | `getNetworks()` | `AddressNetwork[]` |
| `POST /invoice/{code}/address` | `createAddressPayment(code, network)` | `AddressPayment` |
| `GET /invoice/{code}/address` | `listAddressPayments(code)` | `AddressPayment[]` |
| `GET /v1/balance` | `getBalance()` | `{ balances, payouts }` |
| `POST /v1/cheques` | `createCheque({ spendId, asset, amount, … })` | `{ cheque, repeated }` |
| `GET /v1/cheques` | `listCheques({ status, count, offset })` | `Cheque[]` |
| `DELETE /v1/cheques/{id}` | `cancelCheque(idOrCode)` | `{ cheque, repeated }` |
| `POST /v1/transfers` | `transfer({ spendId, userId, asset, amount, comment })` | `{ transfer, repeated }` |
| `GET /v1/stars/price` | `getStarsPrice({ stars, username })` | `{ price, name, min, max }` |
| `POST /v1/stars` | `buyStars({ spendId, username, stars, maxPrice })` | `{ order, repeated }` |
| `GET /v1/stars/{id}` | `getStarsOrder(id)` | `StarsOrder` |
| `GET /v1/stars` | `listStarsOrders({ spendId, limit, before })` | `StarsOrder[]` |
| `POST /v1/invoices/{code}/refund` | `refund(code, { refundId, amount, reason })` | `{ refund, repeated, refundedTotal, refundable, invoice }` |
| `GET /v1/invoices/{code}/refunds` | `listRefunds(code)` | `{ refunds, refundedTotal, refundable, invoice }` |
| `GET /v1/plans` | `listPlans()` | `Plan[]` |
| `POST /v1/plans` | `createPlan({ name, asset, price, periodDays, trialDays, planId })` | `{ plan, repeated }` |
| `POST /v1/plans/{code}/disable` · `enable` | `disablePlan(code)` · `enablePlan(code)` | `Plan` |
| `GET /v1/subscriptions` | `listSubscriptions({ userId, plan, status, limit, offset })` | `{ active?, subscriptions }` |
| — | `hasAccess(userId, { plan })` | `boolean` |
| `GET /v1/subscriptions/{id}` | `getSubscription(id)` | `Subscription` |
| `POST /v1/subscriptions/{id}/cancel` | `cancelSubscription(id)` | `{ subscription, repeated }` |

Parameters are camelCase (`spendId`, `expiresInDays`); the library sends them in the documented form (`spend_id`). Responses are the API fields as is, except `qr` of an address payment, which is turned into an absolute URL (the API returns a site-relative path).

## Errors

Every failed call throws `OroPayError`:

```js
import { OroPayError } from "oropay";

try {
  await oropay.transfer({ spendId: "task-8812-551", userId: 123456789, asset: "USDT", amount: "1.25" });
} catch (e) {
  if (e instanceof OroPayError) {
    e.status;  // HTTP status; 0 — no response (network, timeout)
    e.code;    // "DAILY_LIMIT_EXCEEDED", "SPEND_ID_CONFLICT"…; null for the old invoice methods; "TIMEOUT" / "NETWORK_ERROR"
    e.message; // human-readable text
    e.data;    // the full response body (leftUsd, available…)
  }
}
```

Retry with the same `orderId` / `spend_id` / `refund_id` — money is never taken twice. The library does not retry by itself.

## Webhooks

`verifyWebhook(rawBody, headers, secret, { toleranceSec = 300 })` checks the HMAC-SHA256 `x-cxc-signature` of `` `${x-cxc-timestamp}\n${body}` `` with a constant-time compare, rejects timestamps more than 5 minutes away and returns the parsed event (`invoice.paid`, `invoice.refunded`, `subscription.*`, `test`). On failure it throws `WebhookVerificationError` with `reason`: `MISSING_SIGNATURE`, `MISSING_TIMESTAMP`, `INVALID_TIMESTAMP`, `INVALID_SIGNATURE`, `STALE_TIMESTAMP`, `INVALID_BODY`. `headers` may be Node's `req.headers`, a Fetch `Headers` object or a plain object; `rawBody` is a string or `Buffer` **before** JSON parsing. `signWebhook(secret, timestamp, body)` produces the same signature — handy for testing your handler locally.

## License

MIT
