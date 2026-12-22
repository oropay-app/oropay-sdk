# express-checkout — оплата криптой на сайте / crypto checkout on a website

[Русский](#русский) · [English](#english)

## Русский

Сайт на Express с кнопкой «Оплатить криптой»:

- `POST /checkout` — создаёт счёт и перенаправляет покупателя на страницу оплаты OroPay (`checkoutUrl`): сумма, QR-код, оплата в Telegram или переводом с любого кошелька. После оплаты OroPay вернёт покупателя на `/order/<id>` (`returnUrl`).
- `POST /oropay/webhook` — проверяет подпись (`verifyWebhook`) и отмечает заказ оплаченным.
- `GET /order/:id` — статус заказа. Если вебхук ещё не пришёл (или не настроен), страница сама спрашивает OroPay (`getInvoice`).

Заказы хранятся в памяти (`Map`) — в бою замените на базу.

### Запуск за 10 минут

1. **OroPay:** бот OroPay → «Магазин» → создать приложение → **ключ API** и **секрет вебхука**.
2. `cp .env.example .env` и впишите `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`.
3. `npm install && npm start` (Node.js 20.6+) → откройте http://localhost:3000 → «Оплатить криптой» → на странице оплаты «Оплатить (тест)» → вернитесь на `/order/…` — заказ оплачен.
4. **Вебхук и кнопка возврата.** OroPay принимает `returnUrl` и `callbackUrl` только `https://` с публичным адресом, поэтому на `http://localhost` они не передаются. Поднимите туннель `cloudflared tunnel --url http://localhost:3000`, впишите его адрес в `PUBLIC_URL` и откройте сайт по этому адресу — покупатель вернётся на сайт сам, а заказ отметит вебхук.
5. **Боевой режим:** `OROPAY_TEST_MODE=0`.

| Переменная | Обязательно | Что это |
|---|---|---|
| `OROPAY_API_KEY` | да | Ключ API `cxc_…` |
| `OROPAY_WEBHOOK_SECRET` | да | Секрет вебхука |
| `OROPAY_TEST_MODE` | нет | `1` (по умолчанию) — тестовые счета; `0` — настоящие |
| `PUBLIC_URL` | нет | Публичный `https://` адрес сайта. Пусто — `http://localhost:3000` без вебхука и возврата |
| `PORT` | нет | По умолчанию `3000` |

Библиотека `oropay`: в `examples.zip` — приложенный `../oropay-0.2.0.tgz`, в репозитории — `../../js` (сначала `npm run build` там), после публикации — `npm i oropay`.

---

## English

An Express site with a "Pay with crypto" button:

- `POST /checkout` creates an invoice and redirects to the OroPay hosted checkout (`checkoutUrl`); after payment OroPay sends the buyer back to `/order/<id>` (`returnUrl`).
- `POST /oropay/webhook` verifies the signature (`verifyWebhook`) and marks the order paid.
- `GET /order/:id` shows the status and, if the webhook has not arrived (or is not configured), asks OroPay itself (`getInvoice`).

Run: get an API key + webhook secret (OroPay bot → "Shop"), `cp .env.example .env`, `npm install && npm start` (Node.js 20.6+), open http://localhost:3000, pay with "Pay (test)". `returnUrl` and `callbackUrl` must be public `https://` URLs, so they are skipped on `http://localhost` — use a tunnel (`cloudflared tunnel --url http://localhost:3000`) and set `PUBLIC_URL`. Go live with `OROPAY_TEST_MODE=0`. Orders live in memory — use a database in production.
