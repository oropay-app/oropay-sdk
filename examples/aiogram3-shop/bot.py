"""Telegram-бот, который принимает крипту через OroPay (aiogram 3): вещи и услуги.
A Telegram bot that takes crypto via OroPay (aiogram 3): physical goods and services.
Цифровые товары внутри Telegram продают за звёзды — oropay.app/guides/telegram-stars-vs-crypto

/buy -> счёт OroPay -> кнопка «Оплатить» -> вебхук invoice.paid -> бот подтверждает заказ.
Без вебхука (локально, без туннеля) работает кнопка «Я оплатил» — она спрашивает статус счёта.
"""

import asyncio
import logging
import os
import re
import time
from typing import Any, Dict, Optional

from aiogram import Bot, Dispatcher, F
from aiogram.filters import Command, CommandStart
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from aiohttp import web

from oropay import DEFAULT_BASE_URL, OroPay, OroPayError, WebhookVerificationError, verify_webhook


def load_env(path: str = ".env") -> None:
    """Минимальный загрузчик .env (KEY=VALUE), чтобы не ставить python-dotenv."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env()

BOT_TOKEN = os.environ["BOT_TOKEN"]
OROPAY_WEBHOOK_SECRET = os.environ["OROPAY_WEBHOOK_SECRET"]
# 1 (по умолчанию) — тестовые счета без настоящих денег; 0 — настоящие платежи.
TEST_MODE = os.getenv("OROPAY_TEST_MODE", "1") != "0"
# Публичный https-адрес этого бота (туннель или сервер) — туда OroPay пришлёт вебхук.
PUBLIC_URL = os.getenv("PUBLIC_URL", "").rstrip("/")
PORT = int(os.getenv("PORT", "8080"))

PRICE = os.getenv("PRODUCT_PRICE", "5.00")
CURRENCY = os.getenv("PRODUCT_CURRENCY", "USD")
TITLE = os.getenv("PRODUCT_TITLE", "Футболка, размер M / T-shirt, size M")
CONTENT = os.getenv("PRODUCT_CONTENT", "Заказ принят, готовим к отправке / Order accepted, packing it now")

oropay = OroPay(api_key=os.environ["OROPAY_API_KEY"], base_url=os.getenv("OROPAY_BASE_URL") or DEFAULT_BASE_URL)
bot = Bot(BOT_TOKEN)
dp = Dispatcher()

# Коды счетов, по которым заказ уже подтверждён. В бою храните это в базе данных.
delivered = set()
# Кнопка «Вернуться в @бот» после оплаты; адрес узнаём при запуске.
return_url: Optional[str] = None

# Полей «metadata» в счёте нет, поэтому покупателя кодируем в orderId: tg<chat_id>-<время>.
# orderId уникален и служит ключом идемпотентности (до 128 символов).
ORDER_RE = re.compile(r"^tg(-?\d+)-")


def chat_of(invoice: Dict[str, Any]) -> Optional[int]:
    m = ORDER_RE.match(invoice.get("orderId") or "")
    return int(m.group(1)) if m else None


async def deliver(invoice: Dict[str, Any]) -> None:
    """Подтвердить заказ ровно один раз. Зовут вебхук и кнопка «Я оплатил»."""
    if invoice.get("status") != "PAID" or invoice["code"] in delivered:
        return
    if invoice.get("test") and not TEST_MODE:
        logging.warning("Test payment %s ignored: the bot is in live mode", invoice["code"])
        return
    chat_id = chat_of(invoice)
    if chat_id is None:
        return
    delivered.add(invoice["code"])  # до await: вебхук и кнопка не выдадут дважды
    note = "\n\n🧪 Тестовая оплата / Test payment" if invoice.get("test") else ""
    try:
        await bot.send_message(chat_id, "✅ Оплачено, спасибо! / Paid, thank you!\n\n" + CONTENT + note)
    except Exception:
        delivered.discard(invoice["code"])
        raise


@dp.message(CommandStart())
async def on_start(message: Message) -> None:
    # /start paid — сюда возвращает кнопка «Вернуться в @бот» со страницы оплаты.
    text = "%s\nЦена / Price: %s %s\n\n/buy — купить / buy" % (TITLE, PRICE, CURRENCY)
    if TEST_MODE:
        text += "\n\n🧪 Тестовый режим: деньги не списываются. / Test mode: no real money."
    await message.answer(text)


@dp.message(Command("buy"))
async def on_buy(message: Message) -> None:
    order_id = "tg%d-%d" % (message.chat.id, int(time.time() * 1000))
    try:
        # Клиент синхронный (urllib) — в асинхронном боте зовём его в отдельном потоке.
        invoice = await asyncio.to_thread(
            oropay.create_invoice,
            PRICE,
            currency=CURRENCY,
            order_id=order_id,
            description=TITLE,
            test=TEST_MODE,
            callback_url=PUBLIC_URL + "/oropay/webhook" if PUBLIC_URL else None,
            return_url=return_url,
        )
    except OroPayError as e:
        logging.error("create_invoice failed: %s %s %s", e.status, e.code, e.message)
        await message.answer("Не удалось выставить счёт / Could not create the invoice: " + e.message)
        return

    rows = []
    if TEST_MODE:
        # Тестовый счёт оплачивается только кнопкой «Оплатить (тест)» на странице оплаты.
        rows.append([InlineKeyboardButton(text="🧪 Оплатить (тест) / Pay (test)", url=invoice["checkoutUrl"])])
    else:
        rows.append([InlineKeyboardButton(text="💎 Оплатить / Pay", url=invoice["payUrl"])])
        rows.append([InlineKeyboardButton(text="🌐 Любой кошелёк / Any wallet", url=invoice["checkoutUrl"])])
    rows.append([InlineKeyboardButton(text="🔄 Я оплатил / I've paid", callback_data="check:" + invoice["code"])])
    await message.answer(
        "Счёт / Invoice %s: %s %s\nДействует 1 час. / Valid for 1 hour." % (invoice["code"], invoice["charged"], invoice["currency"]),
        reply_markup=InlineKeyboardMarkup(inline_keyboard=rows),
    )


@dp.callback_query(F.data.startswith("check:"))
async def on_check(call: CallbackQuery) -> None:
    code = call.data.split(":", 1)[1]
    try:
        invoice = await asyncio.to_thread(oropay.get_invoice, code)
    except OroPayError as e:
        await call.answer(e.message, show_alert=True)
        return
    if call.message is None or chat_of(invoice) != call.message.chat.id:
        await call.answer("Счёт не найден / Invoice not found", show_alert=True)
        return
    if invoice["status"] != "PAID":
        await call.answer("Статус / Status: " + invoice["status"], show_alert=True)
        return
    await deliver(invoice)
    await call.answer()


async def oropay_webhook(request: web.Request) -> web.Response:
    raw = await request.read()  # сырые байты: подпись считается по ним, а не по разобранному JSON
    try:
        event = verify_webhook(raw, request.headers, OROPAY_WEBHOOK_SECRET)
    except WebhookVerificationError as e:
        logging.warning("Webhook rejected: %s", e.reason)
        return web.Response(status=401)
    if event["event"] == "invoice.paid":
        try:
            await deliver(event["invoice"])
        except Exception:
            logging.exception("Delivery failed — OroPay will retry the webhook")
            return web.Response(status=500)  # не 2xx — OroPay повторит доставку
    return web.Response(text="ok")


def make_app() -> web.Application:
    app = web.Application()
    app.router.add_post("/oropay/webhook", oropay_webhook)
    return app


async def main() -> None:
    global return_url
    logging.basicConfig(level=logging.INFO)
    me = await bot.get_me()
    return_url = "https://t.me/%s?start=paid" % me.username

    runner = web.AppRunner(make_app())
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", PORT).start()
    logging.info("Webhook: %s/oropay/webhook (local port %d), test mode: %s",
                 PUBLIC_URL or "not set — use the «I've paid» button", PORT, TEST_MODE)
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
