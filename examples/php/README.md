# php — счёт и вебхук без библиотек / invoice and webhook, no libraries

[Русский](#русский) · [English](#english)

## Русский

Два файла на чистом PHP 7.4+ (расширение `curl`):

- `create-invoice.php` — создаёт счёт и перенаправляет покупателя на страницу оплаты OroPay (`checkoutUrl`).
- `webhook.php` — проверяет подпись `x-cxc-signature` (HMAC-SHA256 от `x-cxc-timestamp + "\n" + тело`, `hash_equals`), отвергает запросы старше 5 минут и записывает оплаченный заказ в `paid-orders.log` (в бою — отметка в базе).

### Запуск

1. Бот OroPay → «Магазин» → приложение → **ключ API** и **секрет вебхука**.
2. Задайте переменные окружения веб-сервера (или php-fpm): `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`, `PUBLIC_URL=https://ваш.сайт` (папка, где лежит `webhook.php`), `OROPAY_TEST_MODE=1`.
3. Ссылка «Оплатить» на сайте ведёт на `create-invoice.php`. Покупатель платит (в тестовом режиме — «Оплатить (тест)»), OroPay шлёт вебхук на `PUBLIC_URL/webhook.php` и возвращает покупателя на `PUBLIC_URL/?order=…`.
4. Локально: `OROPAY_API_KEY=… OROPAY_WEBHOOK_SECRET=… php -S localhost:8000` и туннель `cloudflared tunnel --url http://localhost:8000` для вебхука.
5. Боевой режим: `OROPAY_TEST_MODE=0`.

В запросе указан свой `User-Agent`: защита сайта отклоняет некоторые заголовки по умолчанию (например, `Python-urllib/…` — ответ 403, «error code: 1010»).

---

## English

Two plain PHP 7.4+ files (`curl` extension):

- `create-invoice.php` creates an invoice and redirects the buyer to the OroPay checkout (`checkoutUrl`).
- `webhook.php` verifies `x-cxc-signature` (HMAC-SHA256 of `x-cxc-timestamp + "\n" + body`, `hash_equals`), rejects requests older than 5 minutes and appends the paid order to `paid-orders.log` (use your database in production).

Set `OROPAY_API_KEY`, `OROPAY_WEBHOOK_SECRET`, `PUBLIC_URL=https://your.site` and `OROPAY_TEST_MODE=1` in the web server / php-fpm environment, link your "Pay" button to `create-invoice.php`, and go live with `OROPAY_TEST_MODE=0`. The request sends its own `User-Agent`: the site firewall rejects some library defaults (e.g. `Python-urllib/…` → 403 "error code: 1010").
