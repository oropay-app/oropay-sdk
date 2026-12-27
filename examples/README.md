# OroPay — примеры интеграции / integration examples

[Русский](#русский) · [English](#english)

## Русский

Примеры принимают крипту через [OroPay Merchant API](https://oropay.app/merchant). Каждый запускается за 10 минут и по умолчанию работает в **тестовом режиме** — без настоящих денег.

| Папка | Что это | Стек |
|---|---|---|
| [`aiogram3-shop`](aiogram3-shop) | Telegram-бот принимает крипту: `/buy` → оплата → заказ подтверждён | Python 3.9+, aiogram 3, aiohttp |
| [`grammy-shop`](grammy-shop) | Тот же бот | Node.js 20.6+, grammY, TypeScript |
| [`express-checkout`](express-checkout) | Сайт: кнопка «Оплатить» → страница оплаты OroPay → возврат на сайт; вебхук отмечает заказ | Node.js 20.6+, Express |
| [`php`](php) | `create-invoice.php` + `webhook.php` с проверкой подписи | PHP 7.4+, curl |

Нужен готовый магазин, а не пример? Возьмите [telegram-shop-bot](https://github.com/oropay-app/telegram-shop-bot): каталог, заказы, выдача в чате, оплата звёздами и криптой.

### Общее для всех

1. Бот OroPay → «Магазин» → создать приложение → **ключ API** (`cxc_…`) и **секрет вебхука**. Оба показываются один раз; храните их только на сервере.
2. `OROPAY_TEST_MODE=1` (по умолчанию) — тестовые счета: оплачиваются кнопкой «Оплатить (тест)» на странице оплаты, вебхук приходит с `"test": true`. `0` — настоящие платежи.
3. Вебхук OroPay шлёт только на публичный `https://` адрес (не `localhost`). Для разработки поднимите туннель — `cloudflared tunnel --url http://localhost:8080` или `ngrok http 8080` — и укажите его в `PUBLIC_URL`. Без туннеля примеры узнают об оплате запросом статуса счёта.
4. Одно событие может прийти дважды — примеры выдают заказ один раз (по коду счёта).

### Проверить свой обработчик вебхука локально

Подпись — HMAC-SHA256 от `метка + "\n" + тело` секретом вебхука. Отправить себе подписанный `invoice.paid`:

```bash
SECRET='секрет-вебхука'
BODY='{"event":"invoice.paid","invoice":{"code":"PRtest000001","status":"PAID","orderId":"tg123456789-1","test":true}}'
TS=$(($(date +%s) * 1000))
SIG=$(printf '%s\n%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/^.*= //')
curl -i http://localhost:8080/oropay/webhook -H 'Content-Type: application/json' \
  -H "x-cxc-timestamp: $TS" -H "x-cxc-signature: $SIG" -d "$BODY"
```

Ожидается `200`; с другим секретом или изменённым телом — `401`. В кабинете магазина есть и кнопка «Отправить тестовый вебхук» (событие `test`).

### Библиотеки

Библиотека `oropay` ставится вместе с остальными зависимостями примера: Python — из [PyPI](https://pypi.org/project/oropay/), Node.js — из [npm](https://www.npmjs.com/package/oropay). Примерам на PHP она не нужна.

---

## English

Examples of accepting crypto with the [OroPay Merchant API](https://oropay.app/merchant). Each runs in 10 minutes and defaults to **test mode** — no real money.

| Folder | What | Stack |
|---|---|---|
| [`aiogram3-shop`](aiogram3-shop) | Telegram bot that takes crypto: `/buy` → pay → order confirmed | Python 3.9+, aiogram 3, aiohttp |
| [`grammy-shop`](grammy-shop) | The same bot | Node.js 20.6+, grammY, TypeScript |
| [`express-checkout`](express-checkout) | Website: "Pay" → OroPay checkout → back to the site; webhook marks the order paid | Node.js 20.6+, Express |
| [`php`](php) | `create-invoice.php` + `webhook.php` with signature verification | PHP 7.4+, curl |

Need a finished shop rather than an example? Take [telegram-shop-bot](https://github.com/oropay-app/telegram-shop-bot): catalog, orders, delivery in the chat, payments in Stars and crypto.

Common steps: create an app in the OroPay bot ("Shop") to get an **API key** and a **webhook secret**; keep `OROPAY_TEST_MODE=1` while testing (pay with "Pay (test)" on the checkout page; webhooks carry `"test": true`), `0` to go live. Webhooks are only sent to public `https://` URLs — use a tunnel (`cloudflared tunnel --url http://localhost:8080`, `ngrok http 8080`) and set `PUBLIC_URL`; without it the examples poll the invoice status. Events may be redelivered — every example delivers once per invoice code.

To test your webhook handler locally, sign a fake `invoice.paid` with the `openssl` snippet above (signature = HMAC-SHA256 of `timestamp + "\n" + body` with the webhook secret); expect `200`, and `401` with a wrong secret or a modified body.

The `oropay` library is installed with the other dependencies of each example: from [PyPI](https://pypi.org/project/oropay/) for Python and from [npm](https://www.npmjs.com/package/oropay) for Node.js. The PHP examples don't need it.
