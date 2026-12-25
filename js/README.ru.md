# oropay — Node.js / TypeScript

[English](README.md)

Принимайте крипту в Telegram-боте или на сайте за 10 минут. Покупатель платит из кошелька OroPay в Telegram или переводом с любого кошелька и биржи; деньги приходят на баланс владельца магазина.

## Установка

```bash
npm i oropay
```

Без npm — скачайте один файл и положите рядом с кодом:
[`oropay.cjs`](https://oropay.app/merchant/sdk/oropay.cjs) (CommonJS, `require("./oropay.cjs")`) или
[`oropay.mjs`](https://oropay.app/merchant/sdk/oropay.mjs) (ESM, `import ... from "./oropay.mjs"`). Зависимостей нет.

## Быстрый старт за 10 минут

1. **Ключи.** В боте OroPay: «Магазин» → создать приложение. Сохраните **ключ API** (`cxc_…`) и **секрет вебхука** — оба показываются один раз. Ключ держите только на сервере.
2. **Счёт.**

   ```js
   import { OroPay } from "oropay";

   const oropay = new OroPay({ apiKey: process.env.OROPAY_API_KEY });

   const invoice = await oropay.createInvoice({
     amount: "5.00",              // сумма заказа, строкой
     currency: "USD",             // USD, EUR, RUB, UAH
     orderId: "order-1001",       // ваш номер заказа = ключ идемпотентности
     description: "Футболка, размер M",
     test: true,                  // тестовый счёт, без настоящих денег
   });

   // Бот: кнопка на invoice.payUrl (оплата в Telegram).
   // Сайт: перенаправление на invoice.checkoutUrl (страница оплаты: QR, любой кошелёк, возврат на returnUrl).
   ```

3. **Вебхук** — узнать об оплате и выдать заказ:

   ```js
   import express from "express";
   import { verifyWebhook } from "oropay";

   const app = express();
   // Тело нужно сырым: подпись считается по байтам.
   app.post("/oropay/webhook", express.raw({ type: "application/json" }), (req, res) => {
     let event;
     try {
       event = verifyWebhook(req.body, req.headers, process.env.OROPAY_WEBHOOK_SECRET);
     } catch {
       return res.sendStatus(401); // подпись не сошлась или запрос старше 5 минут
     }
     if (event.event === "invoice.paid") {
       const inv = event.invoice;
       // inv.test === true — тестовая оплата: в бою товар не выдавайте.
       // Выдайте заказ inv.orderId, если он ещё не выдан (событие может прийти дважды).
     }
     res.sendStatus(200);
   });
   app.listen(3000);
   ```

4. **Проверка.** Откройте `invoice.checkoutUrl` тестового счёта и нажмите «Оплатить (тест)» — придёт обычный `invoice.paid` с `"test": true`. Затем уберите `test: true` — и принимайте настоящие платежи.

Готовые примеры (бот на grammY, сайт на Express, aiogram, PHP) — в [`examples.zip`](https://oropay.app/merchant/sdk/examples.zip).

## Что важно знать

- **Адрес вебхука** — только `https://` и публичное имя: `localhost` и внутренние адреса запрещены. Для разработки поднимите туннель (`cloudflared tunnel --url http://localhost:3000`, ngrok) и передайте адрес в `callbackUrl` счёта или впишите в кабинете. Без вебхука можно опрашивать `getInvoice(code)`.
- **orderId** — ключ идемпотентности: повтор с тем же `orderId` и суммой вернёт тот же счёт; другая сумма или истёкший счёт — ошибка 409. Генерируйте его один раз и храните; для новой попытки после истечения — новый `orderId` (`1001-2`).
- **Комиссия** берётся из счёта (`feePercent`, `feeAmount`) — не зашивайте 0.75%: у новых магазинов 30 дней (с промокодом 60) комиссия 0%, тогда `feePercent` = `"0"`.
- **Тестовые счета** помечены `test: true` и в API, и в вебхуке. Оплатить тестовый счёт можно только на `checkoutUrl` (кнопка «Оплатить (тест)»), не в Telegram.
- **Повторы вебхука.** Неудачная доставка повторяется (1, 2, 4… минут, до 12 попыток). Обрабатывайте идемпотентно: `invoice.paid` — по `invoice.code`, `invoice.refunded` — по `refund.refundId`, подписки — по `id` события.

## Методы

| API | Метод | Возвращает |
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

Параметры пишутся в camelCase (`spendId`, `expiresInDays`); библиотека сама отправляет их в виде из документации (`spend_id`). Ответы — ровно поля API. Поле `qr` у оплаты на адрес библиотека превращает в полный адрес (API отдаёт путь от корня сайта).

## Ошибки

Любой неуспешный вызов бросает `OroPayError`:

```js
import { OroPayError } from "oropay";

try {
  await oropay.transfer({ spendId: "task-8812-551", userId: 123456789, asset: "USDT", amount: "1.25" });
} catch (e) {
  if (e instanceof OroPayError) {
    e.status;  // HTTP-статус; 0 — нет ответа (сеть, таймаут)
    e.code;    // "DAILY_LIMIT_EXCEEDED", "SPEND_ID_CONFLICT"…; у старых методов счетов — null; "TIMEOUT" / "NETWORK_ERROR"
    e.message; // текст для человека
    e.data;    // тело ответа целиком (leftUsd, available…)
  }
}
```

Повторяйте запрос с тем же `orderId` / `spend_id` / `refund_id` — второй раз деньги не спишутся. Автоповторов в библиотеке нет.

## Вебхуки

`verifyWebhook(rawBody, headers, secret, { toleranceSec = 300 })` — проверяет HMAC-SHA256 (`x-cxc-signature`) от `` `${x-cxc-timestamp}\n${тело}` `` сравнением с постоянным временем, отвергает метку времени дальше 5 минут и возвращает разобранное событие (`invoice.paid`, `invoice.refunded`, `subscription.*`, `test`). При ошибке бросает `WebhookVerificationError` с полем `reason`: `MISSING_SIGNATURE`, `MISSING_TIMESTAMP`, `INVALID_TIMESTAMP`, `INVALID_SIGNATURE`, `STALE_TIMESTAMP`, `INVALID_BODY`.

`headers` — `req.headers` Node, объект `Headers` (fetch, Next.js, Hono) или обычный объект. `rawBody` — строка или `Buffer` **до** разбора JSON.

`signWebhook(secret, timestamp, body)` — та же подпись; удобно, чтобы проверить свой обработчик локально.

## Лицензия

MIT
