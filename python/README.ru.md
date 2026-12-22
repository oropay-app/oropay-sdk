# oropay — Python

[English](README.md)

Принимайте крипту в Telegram-боте или на сайте за 10 минут. Покупатель платит из кошелька OroPay в Telegram или переводом с любого кошелька и биржи; деньги приходят на баланс владельца магазина.

## Установка

```bash
pip install oropay
```

Без pip — скачайте один файл [`oropay.py`](https://oropay.app/merchant/sdk/oropay.py), положите рядом со своим кодом и пишите `import oropay`. Зависимостей нет.

## Быстрый старт за 10 минут

1. **Ключи.** В боте OroPay: «Магазин» → создать приложение. Сохраните **ключ API** (`cxc_…`) и **секрет вебхука** — оба показываются один раз. Ключ держите только на сервере.
2. **Счёт.**

   ```python
   import os
   from oropay import OroPay

   oropay = OroPay(api_key=os.environ["OROPAY_API_KEY"])

   invoice = oropay.create_invoice(
       "5.00",                         # сумма заказа, строкой
       currency="USD",                 # USD, EUR, RUB, UAH
       order_id="order-1001",          # ваш номер заказа = ключ идемпотентности
       description="Футболка, размер M",
       test=True,                      # тестовый счёт, без настоящих денег
   )
   # Бот: кнопка на invoice["payUrl"] (оплата в Telegram).
   # Сайт: перенаправление на invoice["checkoutUrl"] (страница оплаты: QR, любой кошелёк, возврат на return_url).
   ```

3. **Вебхук** — узнать об оплате и выдать заказ (пример на aiohttp; во Flask — `request.get_data()`, в Django — `request.body`):

   ```python
   from aiohttp import web
   from oropay import verify_webhook, WebhookVerificationError

   async def oropay_webhook(request: web.Request) -> web.Response:
       raw = await request.read()  # сырые байты, до разбора JSON
       try:
           event = verify_webhook(raw, request.headers, os.environ["OROPAY_WEBHOOK_SECRET"])
       except WebhookVerificationError:
           return web.Response(status=401)  # подпись не сошлась или запрос старше 5 минут
       if event["event"] == "invoice.paid":
           inv = event["invoice"]
           # inv["test"] is True — тестовая оплата: в бою товар не выдавайте.
           # Выдайте заказ inv["orderId"], если он ещё не выдан (событие может прийти дважды).
       return web.Response(text="ok")
   ```

4. **Проверка.** Откройте `checkoutUrl` тестового счёта и нажмите «Оплатить (тест)» — придёт обычный `invoice.paid` с `"test": true`. Затем уберите `test=True` — и принимайте настоящие платежи.

Готовые примеры (бот на aiogram 3, grammY, сайт на Express, PHP) — в [`examples.zip`](https://oropay.app/merchant/sdk/examples.zip).

## Что важно знать

- **Синхронный клиент** на `urllib`. В асинхронном коде (aiogram, aiohttp, FastAPI) вызывайте его через `await asyncio.to_thread(oropay.create_invoice, ...)`.
- **User-Agent.** Защита сайта отклоняет заголовок по умолчанию `Python-urllib/…` (403, «error code: 1010»); библиотека всегда шлёт свой — `oropay-python/0.2.0`.
- **Адрес вебхука** — только `https://` и публичное имя: `localhost` и внутренние адреса запрещены. Для разработки поднимите туннель (`cloudflared tunnel --url http://localhost:8080`, ngrok) и передайте адрес в `callback_url` счёта или впишите в кабинете. Без вебхука можно опрашивать `get_invoice(code)`.
- **order_id** — ключ идемпотентности: повтор с тем же `order_id` и суммой вернёт тот же счёт; другая сумма или истёкший счёт — ошибка 409. Генерируйте его один раз и храните.
- **Комиссия** берётся из счёта (`feePercent`, `feeAmount`) — не зашивайте 0.75%: у новых магазинов 30 дней (с промокодом 60) комиссия 0%, тогда `feePercent` = `"0"`.
- **Тестовые счета** помечены `"test": true` и в API, и в вебхуке; оплатить их можно только на `checkoutUrl`, не в Telegram.
- **Повторы вебхука.** Неудачная доставка повторяется до 12 раз. Обрабатывайте идемпотентно: `invoice.paid` — по `invoice["code"]`, `invoice.refunded` — по `refund["refundId"]`, подписки — по `id` события.

## Методы

| API | Метод | Возвращает |
|---|---|---|
| `POST /invoice` | `create_invoice(amount, currency=, order_id=, description=, fee_mode=, callback_url=, return_url=, payment_methods=, test=)` | счёт (dict) |
| `GET /invoice/{code}` | `get_invoice(code)` | счёт |
| `POST /invoice/{code}/cancel` | `cancel_invoice(code)` | счёт |
| `GET /invoices` | `list_invoices(limit=, status=, cursor=)` | `{"invoices", "nextCursor"}` |
| `GET /networks` | `get_networks()` | list |
| `POST /invoice/{code}/address` | `create_address_payment(code, network)` | оплата на адрес |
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
| `POST /v1/plans/{code}/disable` · `enable` | `disable_plan(code)` · `enable_plan(code)` | тариф |
| `GET /v1/subscriptions` | `list_subscriptions(user_id=, plan=, status=, limit=, offset=)` | `{"active"?, "subscriptions"}` |
| — | `has_access(user_id, plan=None)` | `bool` |
| `GET /v1/subscriptions/{id}` | `get_subscription(id)` | подписка |
| `POST /v1/subscriptions/{id}/cancel` | `cancel_subscription(id)` | `{"subscription", "repeated"}` |

Ответы — обычные `dict` с полями API как есть (camelCase). Поле `qr` у оплаты на адрес библиотека превращает в полный адрес.

## Ошибки

```python
from oropay import OroPayError

try:
    oropay.transfer("task-8812-551", 123456789, "USDT", "1.25")
except OroPayError as e:
    e.status   # HTTP-статус; 0 — нет ответа (сеть, таймаут)
    e.code     # "DAILY_LIMIT_EXCEEDED", "SPEND_ID_CONFLICT"…; у старых методов счетов — None; "TIMEOUT" / "NETWORK_ERROR"
    e.message  # текст для человека
    e.data     # тело ответа целиком (leftUsd, available…)
```

Повторяйте запрос с тем же `order_id` / `spend_id` / `refund_id` — второй раз деньги не спишутся. Автоповторов нет.

## Вебхуки

`verify_webhook(raw_body, headers, secret, tolerance=300)` проверяет HMAC-SHA256 (`x-cxc-signature`) от `b"{x-cxc-timestamp}\n" + тело` через `hmac.compare_digest`, отвергает метку времени дальше 5 минут и возвращает событие (`dict`). При ошибке — `WebhookVerificationError` с полем `reason`: `MISSING_SIGNATURE`, `MISSING_TIMESTAMP`, `INVALID_TIMESTAMP`, `INVALID_SIGNATURE`, `STALE_TIMESTAMP`, `INVALID_BODY`. Заголовки ищутся без учёта регистра (dict, aiohttp, Flask, Django `request.headers`, Starlette). `sign_webhook(secret, timestamp, body)` — та же подпись для локальных тестов.

## Лицензия

MIT
