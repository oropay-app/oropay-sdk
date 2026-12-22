# grammy-shop — оплата криптой в Telegram-боте / crypto payments in a Telegram bot

[Русский](#русский) · [English](#english)

## Русский

Бот на [grammY](https://grammy.dev) + TypeScript принимает крипту: `/buy` → счёт OroPay → кнопка оплаты → после оплаты бот сам подтверждает заказ. Тот же сценарий, что в `aiogram3-shop`.

> **Что можно продавать.** Вещи и услуги вне Telegram — за крипту. Цифровые товары внутри Telegram (файлы, подписки, предметы в играх) правила Telegram разрешают продавать только за звёзды: их тоже принимает OroPay — `"paymentMethods": ["stars"]`, [документация](https://oropay.app/merchant#invoice-stars).

- **«Оплатить»** — в бот OroPay (`payUrl`), **«Любой кошелёк»** — страница оплаты (`checkoutUrl`). В тестовом режиме — одна кнопка **«Оплатить (тест)»**.
- После оплаты кнопка «Вернуться в @ваш_бот» (`returnUrl`).
- Покупатель закодирован в `orderId`: `tg<chat_id>-<время>` (поля metadata у счёта нет).
- Вебхук — `node:http` в том же процессе, проверка подписи библиотекой `oropay`. Без вебхука работает кнопка **«Я оплатил»**.

### Запуск за 10 минут

1. **Бот:** [@BotFather](https://t.me/BotFather) → `/newbot` → токен.
2. **OroPay:** бот OroPay → «Магазин» → создать приложение → **ключ API** и **секрет вебхука**.
3. **Настройки:** `cp .env.example .env` и впишите `BOT_TOKEN`, `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`.
4. **Зависимости** (Node.js 20.6+): `npm install`
5. **Запуск:** `npm start`. В Telegram: `/buy` → «Оплатить (тест)» → на странице «Оплатить (тест)» → «Я оплатил» → товар.
6. **Вебхук:** `cloudflared tunnel --url http://localhost:8080` (или ngrok) → адрес `https://…` в `PUBLIC_URL` → перезапуск. Товар приходит сам.
7. **Боевой режим:** `OROPAY_TEST_MODE=0`.

Переменные окружения — те же, что в [`aiogram3-shop`](../aiogram3-shop/README.md#переменные-окружения): `BOT_TOKEN`, `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`, `OROPAY_TEST_MODE`, `PUBLIC_URL`, `PORT`, `PRODUCT_*`.

### Где библиотека oropay

В `examples.zip` зависимость указывает на приложенный архив `../oropay-0.2.0.tgz` — `npm install` поставит её сам. В репозитории — на `../../js` (сначала соберите: `cd ../../js && npm install && npm run build`). Когда пакет появится в npm — замените на `"oropay": "^0.2.0"`.

### Перед боем

- `delivered` живёт в памяти — храните выданные заказы в базе (уникально по коду счёта).
- На ответ не-2xx OroPay повторит вебхук; бот отвечает 500, если не смог отправить товар.
- Ключи — только на сервере.

---

## English

A [grammY](https://grammy.dev) + TypeScript bot that takes crypto: `/buy` → OroPay invoice → pay button → the bot confirms the order after payment. Same flow as `aiogram3-shop`.

> **What you can sell.** Physical goods and real-world services: crypto is fine. Digital goods inside Telegram (files, subscriptions, game items) must be sold for Telegram Stars. OroPay takes Stars too: `"paymentMethods": ["stars"]`. [Stars or crypto?](https://oropay.app/guides/telegram-stars-vs-crypto)

1. Get a bot token from [@BotFather](https://t.me/BotFather) and an OroPay **API key** + **webhook secret** (OroPay bot → "Shop" → create an app).
2. `cp .env.example .env`, fill in `BOT_TOKEN`, `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`.
3. `npm install && npm start` (Node.js 20.6+). In Telegram: `/buy` → "Pay (test)" → "Pay (test)" on the page → "I've paid".
4. For automatic delivery start a tunnel (`cloudflared tunnel --url http://localhost:8080`), set `PUBLIC_URL` to its `https://` URL, restart.
5. Go live with `OROPAY_TEST_MODE=0` (test payments are then ignored).

The buyer is encoded in `orderId` (`tg<chat_id>-<time>`) because invoices have no metadata field. In `examples.zip` the `oropay` dependency points to the bundled `../oropay-0.2.0.tgz`; in the repo — to `../../js` (build it first); once on npm — `"oropay": "^0.2.0"`. Before production, keep delivered orders in a database.
