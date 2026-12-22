# oropay — Python

Client for the [OroPay Merchant API](https://oropay.app/merchant/en): crypto invoices for Telegram bots and websites, signed webhooks, subscriptions, payouts and refunds. Pure standard library (`urllib`, `hmac`, `hashlib`, `json`), Python 3.8+, no dependencies.

[Docs](https://oropay.app/merchant/en) · [Guide: accept USDT in a Telegram bot](https://oropay.app/guides/accept-usdt-telegram-bot) · [Документация на русском](https://oropay.app/merchant)

Accept crypto in a Telegram bot or on a website in 10 minutes. Buyers pay from their OroPay wallet in Telegram or by a transfer from any wallet or exchange; funds land on the shop owner's balance.

## Install

```bash
pip install oropay
```

No pip? Download the single file [`oropay.py`](https://oropay.app/merchant/sdk/oropay.py), put it next to your code and `import oropay`. No dependencies.

## 10-minute quick start

1. **Keys.** In the OroPay bot: "Shop" → create an app. Save the **API key** (`cxc_…`) and the **webhook secret** — each is shown once. Keep the key on the server.
2. **Invoice.**

   ```python
   import os
   from oropay import OroPay

   oropay = OroPay(api_key=os.environ["OROPAY_API_KEY"])
   invoice = oropay.create_invoice("5.00", currency="USD", order_id="order-1001",
                                   description="T-shirt, size M", test=True)
   # Bot: a button to invoice["payUrl"]; website: redirect to invoice["checkoutUrl"].
   ```

3. **Webhook** (aiohttp; Flask — `request.get_data()`, Django — `request.body`):

   ```python
   import os
   from aiohttp import web
   from oropay import verify_webhook, WebhookVerificationError

   async def oropay_webhook(request: web.Request) -> web.Response:
       raw = await request.read()  # raw bytes, before JSON parsing
       try:
           event = verify_webhook(raw, request.headers, os.environ["OROPAY_WEBHOOK_SECRET"])
       except WebhookVerificationError:
           return web.Response(status=401)
       if event["event"] == "invoice.paid" and not event["invoice"]["test"]:
           ...  # deliver order event["invoice"]["orderId"] once
       return web.Response(text="ok")
   ```

4. **Try it.** Open the test invoice's `checkoutUrl`, press "Pay (test)" — a regular `invoice.paid` with `"test": true` arrives. Then drop `test=True`.

Ready-made examples (aiogram 3 bot, grammY, Express website, PHP): [`examples.zip`](https://oropay.app/merchant/sdk/examples.zip).

## Good to know

- **Synchronous client** (urllib). In async code use `await asyncio.to_thread(oropay.create_invoice, ...)`.
- **User-Agent.** The site firewall rejects the default `Python-urllib/…` (403 "error code: 1010"); the library always sends `oropay-python/0.2.0`.
- **Webhook URL** must be `https://` with a public host (no `localhost`/private IPs) — use a tunnel in development, or poll `get_invoice(code)`.
- **order_id** is the idempotency key: the same `order_id` and amount returns the same invoice; a different amount or an expired invoice → 409. Generate it once and store it.
- **Fees** come from the invoice (`feePercent`, `feeAmount`) — don't hard-code 0.75%: new shops pay 0% for 30 days (60 with a promo code), and then `feePercent` is `"0"`.
- **Test invoices** carry `"test": true` in the API and in webhooks. They can only be paid on `checkoutUrl`, not in Telegram.
- **Webhook retries.** Failed deliveries are retried up to 12 times. Be idempotent: `invoice.paid` by `invoice["code"]`, `invoice.refunded` by `refund["refundId"]`, subscriptions by the event `id`.

## Methods

| API | Method | Returns |
|---|---|---|
| `POST /invoice` | `create_invoice(amount, currency=, order_id=, description=, fee_mode=, callback_url=, return_url=, payment_methods=, test=)` | invoice (`dict`) |
| `GET /invoice/{code}` | `get_invoice(code)` | invoice |
| `POST /invoice/{code}/cancel` | `cancel_invoice(code)` | invoice |
| `GET /invoices` | `list_invoices(limit=, status=, cursor=)` | `{"invoices", "nextCursor"}` |
| `GET /networks` | `get_networks()` | list |
| `POST /invoice/{code}/address` | `create_address_payment(code, network)` | address payment |
| `GET /invoice/{code}/address` | `list_address_payments(code)` | list |
| `GET /v1/balance` | `get_balance()` | `{"balances", "payouts"}` |
| `POST /v1/cheques` | `create_cheque(spend_id, asset, amount, activations=, …)` | `{"cheque", "repeated"}` |
| `GET /v1/cheques` | `list_cheques(status=, count=, offset=)` | list |
| `DELETE /v1/cheques/{id}` | `cancel_cheque(id_or_code)` | `{"cheque", "repeated"}` |
| `POST /v1/transfers` | `transfer(spend_id, user_id, asset, amount, comment=)` | `{"transfer", "repeated"}` |
| `GET /v1/stars/price` | `get_stars_price(stars, username=)` | `{"price", "name", "min", "max"}` |
| `POST /v1/stars` | `buy_stars(spend_id, username, stars, max_price=)` | `{"order", "repeated"}` |
| `GET /v1/stars/{id}` | `get_stars_order(order_id)` | `dict` |
| `GET /v1/stars` | `list_stars_orders(spend_id=, limit=, before=)` | `list[dict]` |
| `POST /v1/invoices/{code}/refund` | `refund(code, refund_id, amount=, reason=)` | `{"refund", "repeated", "refundedTotal", "refundable", "invoice"}` |
| `GET /v1/invoices/{code}/refunds` | `list_refunds(code)` | `{"refunds", "refundedTotal", "refundable", "invoice"}` |
| `GET /v1/plans` | `list_plans()` | list |
| `POST /v1/plans` | `create_plan(name, asset, price, period_days, trial_days=, description=, plan_id=)` | `{"plan", "repeated"}` |
| `POST /v1/plans/{code}/disable` · `enable` | `disable_plan(code)` · `enable_plan(code)` | plan |
| `GET /v1/subscriptions` | `list_subscriptions(user_id=, plan=, status=, limit=, offset=)` | `{"active"?, "subscriptions"}` |
| — | `has_access(user_id, plan=None)` | `bool` |
| `GET /v1/subscriptions/{id}` | `get_subscription(id)` | subscription |
| `POST /v1/subscriptions/{id}/cancel` | `cancel_subscription(id)` | `{"subscription", "repeated"}` |

Responses are plain `dict`s with the API fields as is (camelCase). `qr` of an address payment is turned into an absolute URL.

## Errors

```python
from oropay import OroPayError

try:
    oropay.transfer("task-8812-551", 123456789, "USDT", "1.25")
except OroPayError as e:
    e.status   # HTTP status; 0 — no response (network, timeout)
    e.code     # "DAILY_LIMIT_EXCEEDED", "SPEND_ID_CONFLICT"…; None for the old invoice methods; "TIMEOUT" / "NETWORK_ERROR"
    e.message  # human-readable text
    e.data     # the full response body (leftUsd, available…)
```

Retry with the same `order_id` / `spend_id` / `refund_id` — money is never taken twice. The library does not retry by itself.

## Webhooks

`verify_webhook(raw_body, headers, secret, tolerance=300)` checks the HMAC-SHA256 `x-cxc-signature` of `b"{x-cxc-timestamp}\n" + body` with `hmac.compare_digest`, rejects timestamps more than 5 minutes away and returns the event (`dict`). On failure it raises `WebhookVerificationError` with `reason`: `MISSING_SIGNATURE`, `MISSING_TIMESTAMP`, `INVALID_TIMESTAMP`, `INVALID_SIGNATURE`, `STALE_TIMESTAMP`, `INVALID_BODY`. Header lookup is case-insensitive (dict, aiohttp, Flask, Django `request.headers`, Starlette). `sign_webhook(secret, timestamp, body)` produces the same signature for local tests.

## License

MIT
