# aiogram3-shop — оплата криптой в Telegram-боте / crypto payments in a Telegram bot

[Русский](#русский) · [English](#english)

## Русский

Бот на aiogram 3 принимает крипту: `/buy` → счёт OroPay → кнопка оплаты → после оплаты бот сам подтверждает заказ.

> **Что можно продавать.** Вещи и услуги вне Telegram — за крипту. Цифровые товары внутри Telegram (файлы, подписки, предметы в играх) правила Telegram разрешают продавать только за звёзды: их тоже принимает OroPay — `"paymentMethods": ["stars"]`, [документация](https://oropay.app/merchant#invoice-stars).

- Кнопка **«Оплатить»** ведёт в бот OroPay (`payUrl`), **«Любой кошелёк»** — на страницу оплаты (`checkoutUrl`: QR, перевод с любого кошелька или биржи). В тестовом режиме — одна кнопка **«Оплатить (тест)»**: тестовый счёт оплачивается только на странице оплаты.
- После оплаты кнопка «Вернуться в @ваш_бот» возвращает покупателя в бот (`returnUrl`).
- Поля metadata у счёта нет, поэтому покупатель закодирован в `orderId`: `tg<chat_id>-<время>`. Он же — ключ идемпотентности.
- Вебхук принимает aiohttp в том же процессе: проверка подписи → выдача товара один раз. Без вебхука (локально, без туннеля) работает кнопка **«Я оплатил»** — бот спрашивает статус счёта.

### Запуск за 10 минут

1. **Бот:** [@BotFather](https://t.me/BotFather) → `/newbot` → токен.
2. **OroPay:** бот OroPay → «Магазин» → создать приложение → **ключ API** (`cxc_…`) и **секрет вебхука** (показываются один раз).
3. **Настройки:** `cp .env.example .env` и впишите `BOT_TOKEN`, `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`.
4. **Зависимости** (Python 3.9+):
   ```bash
   python -m venv .venv && . .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   ```
5. **Запуск:** `python bot.py`. В Telegram: `/buy` → «Оплатить (тест)» → на странице «Оплатить (тест)» → в боте «Я оплатил» → товар пришёл.
6. **Вебхук** (товар приходит сам, без кнопки): поднимите туннель `cloudflared tunnel --url http://localhost:8080` (или ngrok), впишите выданный `https://…` в `PUBLIC_URL` и перезапустите бота. Адрес уходит в каждый счёт (`callbackUrl`), в кабинете ничего настраивать не нужно.
7. **Боевой режим:** `OROPAY_TEST_MODE=0` — настоящие платежи; тестовые оплаты бот тогда игнорирует.

### Переменные окружения

| Переменная | Обязательно | Что это |
|---|---|---|
| `BOT_TOKEN` | да | Токен бота от @BotFather |
| `OROPAY_API_KEY` | да | Ключ API `cxc_…` |
| `OROPAY_WEBHOOK_SECRET` | да | Секрет вебхука (не ключ API) |
| `OROPAY_TEST_MODE` | нет | `1` (по умолчанию) — тестовые счета; `0` — настоящие |
| `PUBLIC_URL` | нет | Публичный `https://` адрес для вебхука. Пусто — только кнопка «Я оплатил» |
| `PORT` | нет | Порт вебхука, по умолчанию `8080` |
| `PRODUCT_TITLE`, `PRODUCT_PRICE`, `PRODUCT_CURRENCY`, `PRODUCT_CONTENT` | нет | Товар: название, цена, валюта (USD, EUR, RUB, UAH), что прислать после оплаты |

### Где библиотека oropay

В `examples.zip` файл `oropay.py` лежит рядом с `bot.py` — ничего ставить не нужно. В репозитории: `PYTHONPATH=../../python/src python bot.py` или `pip install -e ../../python`. Когда пакет появится в PyPI — `pip install oropay`.

### Перед боем

- Множество `delivered` живёт в памяти — храните выданные заказы в базе (уникально по коду счёта).
- Вебхук может прийти повторно; на ответ не-2xx OroPay повторит доставку — бот отвечает 500, если не смог отправить товар.
- Ключи — только на сервере, не в репозитории.

---

## English

An aiogram 3 bot that takes crypto: `/buy` → OroPay invoice → pay button → after payment the bot confirms the order.

> **What you can sell.** Physical goods and real-world services: crypto is fine. Digital goods inside Telegram (files, subscriptions, game items) must be sold for Telegram Stars. OroPay takes Stars too: `"paymentMethods": ["stars"]`. [Stars or crypto?](https://oropay.app/guides/telegram-stars-vs-crypto)

- **"Pay"** opens the OroPay bot (`payUrl`), **"Any wallet"** opens the hosted checkout (`checkoutUrl`: QR, transfer from any wallet or exchange). In test mode there is a single **"Pay (test)"** button: test invoices can only be paid on the checkout page.
- After payment, a "Back to @your_bot" button returns the buyer (`returnUrl`).
- Invoices have no metadata field, so the buyer is encoded in `orderId`: `tg<chat_id>-<time>`. It is also the idempotency key.
- The webhook is served by aiohttp in the same process: verify the signature → deliver once. Without a webhook (local run, no tunnel) the **"I've paid"** button asks OroPay for the invoice status.

### Run in 10 minutes

1. **Bot:** [@BotFather](https://t.me/BotFather) → `/newbot` → token.
2. **OroPay:** OroPay bot → "Shop" → create an app → **API key** (`cxc_…`) and **webhook secret** (shown once).
3. **Config:** `cp .env.example .env`, fill in `BOT_TOKEN`, `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`.
4. **Dependencies** (Python 3.9+): `python -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt`
5. **Run:** `python bot.py`. In Telegram: `/buy` → "Pay (test)" → "Pay (test)" on the page → "I've paid" in the bot → the order is confirmed.
6. **Webhook** (automatic delivery): start a tunnel `cloudflared tunnel --url http://localhost:8080` (or ngrok), put the `https://…` URL into `PUBLIC_URL`, restart. It is sent with every invoice (`callbackUrl`) — nothing to configure in the dashboard.
7. **Go live:** `OROPAY_TEST_MODE=0` — real payments; test payments are then ignored.

Environment variables are listed in the table above. In `examples.zip`, `oropay.py` sits next to `bot.py`; in the repo use `PYTHONPATH=../../python/src`; once on PyPI — `pip install oropay`. Before production: store delivered orders in a database (unique by invoice code), keep keys on the server only.
