/**
 * Telegram-бот, который принимает крипту через OroPay (grammY): вещи и услуги.
 * A Telegram bot that takes crypto via OroPay (grammY): physical goods and services.
 * Цифровые товары внутри Telegram продают за звёзды — oropay.app/guides/telegram-stars-vs-crypto
 *
 * /buy → счёт OroPay → кнопка «Оплатить» → вебхук invoice.paid → бот подтверждает заказ.
 * Без вебхука (локально, без туннеля) работает кнопка «Я оплатил» — она спрашивает статус счёта.
 */
import { createServer } from "node:http";
import { Bot, InlineKeyboard } from "grammy";
import { OroPay, OroPayError, verifyWebhook, WebhookVerificationError, type Invoice } from "oropay";

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") throw new Error(`Set ${name} in .env`);
  return value;
}

const BOT_TOKEN = env("BOT_TOKEN");
const OROPAY_WEBHOOK_SECRET = env("OROPAY_WEBHOOK_SECRET");
// 1 (по умолчанию) — тестовые счета без настоящих денег; 0 — настоящие платежи.
const TEST_MODE = process.env.OROPAY_TEST_MODE !== "0";
// Публичный https-адрес этого бота (туннель или сервер) — туда OroPay пришлёт вебхук.
const PUBLIC_URL = (process.env.PUBLIC_URL ?? "").replace(/\/+$/, "");
const PORT = Number(process.env.PORT || 8080);

const PRODUCT = {
  title: env("PRODUCT_TITLE", "Футболка, размер M / T-shirt, size M"),
  price: env("PRODUCT_PRICE", "5.00"),
  currency: env("PRODUCT_CURRENCY", "USD") as "USD" | "EUR" | "RUB" | "UAH",
  content: env("PRODUCT_CONTENT", "Заказ принят, готовим к отправке / Order accepted, packing it now"),
};

const oropay = new OroPay({ apiKey: env("OROPAY_API_KEY"), baseUrl: process.env.OROPAY_BASE_URL || undefined });
const bot = new Bot(BOT_TOKEN);

// Коды счетов, по которым заказ уже подтверждён. В бою храните это в базе данных.
const delivered = new Set<string>();
// Кнопка «Вернуться в @бот» после оплаты; адрес узнаём при запуске.
let returnUrl: string | undefined;

// Поля «metadata» в счёте нет, поэтому покупателя кодируем в orderId: tg<chat_id>-<время>.
// orderId уникален и служит ключом идемпотентности (до 128 символов).
function chatOf(invoice: Invoice): number | null {
  const m = /^tg(-?\d+)-/.exec(invoice.orderId ?? "");
  return m ? Number(m[1]) : null;
}

/** Подтвердить заказ ровно один раз. Зовут вебхук и кнопка «Я оплатил». */
async function deliver(invoice: Invoice): Promise<void> {
  if (invoice.status !== "PAID" || delivered.has(invoice.code)) return;
  if (invoice.test && !TEST_MODE) {
    console.warn(`Test payment ${invoice.code} ignored: the bot is in live mode`);
    return;
  }
  const chatId = chatOf(invoice);
  if (chatId === null) return;
  delivered.add(invoice.code); // до await: вебхук и кнопка не выдадут дважды
  const note = invoice.test ? "\n\n🧪 Тестовая оплата / Test payment" : "";
  try {
    await bot.api.sendMessage(chatId, `✅ Оплачено, спасибо! / Paid, thank you!\n\n${PRODUCT.content}${note}`);
  } catch (err) {
    delivered.delete(invoice.code);
    throw err;
  }
}

bot.command("start", async (ctx) => {
  // /start paid — сюда возвращает кнопка «Вернуться в @бот» со страницы оплаты.
  let text = `${PRODUCT.title}\nЦена / Price: ${PRODUCT.price} ${PRODUCT.currency}\n\n/buy — купить / buy`;
  if (TEST_MODE) text += "\n\n🧪 Тестовый режим: деньги не списываются. / Test mode: no real money.";
  await ctx.reply(text);
});

bot.command("buy", async (ctx) => {
  const orderId = `tg${ctx.chat.id}-${Date.now()}`;
  let invoice: Invoice;
  try {
    invoice = await oropay.createInvoice({
      amount: PRODUCT.price,
      currency: PRODUCT.currency,
      orderId,
      description: PRODUCT.title,
      test: TEST_MODE,
      callbackUrl: PUBLIC_URL ? `${PUBLIC_URL}/oropay/webhook` : undefined,
      returnUrl,
    });
  } catch (err) {
    const message = err instanceof OroPayError ? err.message : String(err);
    console.error("createInvoice failed:", err);
    await ctx.reply(`Не удалось выставить счёт / Could not create the invoice: ${message}`);
    return;
  }

  const keyboard = new InlineKeyboard();
  if (TEST_MODE) {
    // Тестовый счёт оплачивается только кнопкой «Оплатить (тест)» на странице оплаты.
    keyboard.url("🧪 Оплатить (тест) / Pay (test)", invoice.checkoutUrl).row();
  } else {
    keyboard.url("💎 Оплатить / Pay", invoice.payUrl).row();
    keyboard.url("🌐 Любой кошелёк / Any wallet", invoice.checkoutUrl).row();
  }
  keyboard.text("🔄 Я оплатил / I've paid", `check:${invoice.code}`);
  await ctx.reply(
    `Счёт / Invoice ${invoice.code}: ${invoice.charged} ${invoice.currency}\nДействует 1 час. / Valid for 1 hour.`,
    { reply_markup: keyboard },
  );
});

bot.callbackQuery(/^check:(PR\w+)$/, async (ctx) => {
  let invoice: Invoice;
  try {
    invoice = await oropay.getInvoice(ctx.match[1]);
  } catch (err) {
    await ctx.answerCallbackQuery({ text: err instanceof OroPayError ? err.message : "Error", show_alert: true });
    return;
  }
  if (chatOf(invoice) !== ctx.chat?.id) {
    await ctx.answerCallbackQuery({ text: "Счёт не найден / Invoice not found", show_alert: true });
    return;
  }
  if (invoice.status !== "PAID") {
    await ctx.answerCallbackQuery({ text: `Статус / Status: ${invoice.status}`, show_alert: true });
    return;
  }
  await deliver(invoice);
  await ctx.answerCallbackQuery();
});

// Вебхук OroPay: POST /oropay/webhook. Тело читаем сырым — подпись считается по байтам.
const server = createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/oropay/webhook") {
    res.writeHead(404).end();
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  let event;
  try {
    event = verifyWebhook(Buffer.concat(chunks), req.headers, OROPAY_WEBHOOK_SECRET);
  } catch (err) {
    console.warn("Webhook rejected:", err instanceof WebhookVerificationError ? err.reason : err);
    res.writeHead(401).end();
    return;
  }
  try {
    if (event.event === "invoice.paid") await deliver(event.invoice);
    res.writeHead(200).end("ok");
  } catch (err) {
    console.error("Delivery failed — OroPay will retry the webhook:", err);
    res.writeHead(500).end(); // не 2xx — OroPay повторит доставку
  }
});

await bot.init();
returnUrl = `https://t.me/${bot.botInfo.username}?start=paid`;
server.listen(PORT, () => {
  console.log(`Webhook: ${PUBLIC_URL || "PUBLIC_URL not set — use the «I've paid» button"}/oropay/webhook (local port ${PORT}), test mode: ${TEST_MODE}`);
});
bot.catch((err) => console.error("Bot error:", err.error));
void bot.start();
