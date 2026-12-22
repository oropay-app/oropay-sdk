/**
 * Сайт с оплатой криптой через OroPay (Express).
 * A website that accepts crypto via OroPay (Express).
 *
 * POST /checkout       — создаёт счёт и отправляет покупателя на страницу оплаты OroPay (checkoutUrl);
 *                        после оплаты OroPay вернёт его на /order/<id> (returnUrl).
 * POST /oropay/webhook — проверяет подпись и отмечает заказ оплаченным.
 * GET  /order/:id      — статус заказа (если вебхук ещё не пришёл — спрашивает OroPay сам).
 */
import { randomUUID } from "node:crypto";
import express from "express";
import { OroPay, OroPayError, verifyWebhook, WebhookVerificationError } from "oropay";

const PORT = Number(process.env.PORT || 3000);
// Публичный адрес сайта. OroPay принимает returnUrl и callbackUrl только https —
// на http://localhost они не передаются (тогда статус узнаём запросом).
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const HTTPS = PUBLIC_URL.startsWith("https://");
// 1 (по умолчанию) — тестовые счета без настоящих денег; 0 — настоящие платежи.
const TEST_MODE = process.env.OROPAY_TEST_MODE !== "0";
const WEBHOOK_SECRET = process.env.OROPAY_WEBHOOK_SECRET;
if (!process.env.OROPAY_API_KEY || !WEBHOOK_SECRET) throw new Error("Set OROPAY_API_KEY and OROPAY_WEBHOOK_SECRET in .env");

const PRODUCT = { title: "Электронная книга / E-book", price: "5.00", currency: "USD" };

const oropay = new OroPay({ apiKey: process.env.OROPAY_API_KEY, baseUrl: process.env.OROPAY_BASE_URL || undefined });
// orderId → { status: "pending" | "paid", invoiceCode, test }. В бою — база данных.
const orders = new Map();

const app = express();

const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>OroPay demo shop</title><body style="font-family:system-ui;max-width:520px;margin:40px auto;padding:0 16px">${body}</body>`;

app.get("/", (_req, res) => {
  res.type("html").send(page(`
    <h1>${PRODUCT.title}</h1>
    <p>${PRODUCT.price} ${PRODUCT.currency}${TEST_MODE ? " · 🧪 тестовый режим / test mode" : ""}</p>
    <form method="post" action="/checkout"><button style="font-size:18px;padding:10px 18px">Оплатить криптой / Pay with crypto</button></form>`));
});

app.post("/checkout", async (_req, res) => {
  const orderId = `web-${randomUUID()}`; // в бою — номер заказа из вашей базы
  try {
    const invoice = await oropay.createInvoice({
      amount: PRODUCT.price,
      currency: PRODUCT.currency,
      orderId,
      description: PRODUCT.title,
      test: TEST_MODE,
      returnUrl: HTTPS ? `${PUBLIC_URL}/order/${orderId}` : undefined,
      callbackUrl: HTTPS ? `${PUBLIC_URL}/oropay/webhook` : undefined,
    });
    orders.set(orderId, { status: "pending", invoiceCode: invoice.code, test: invoice.test });
    res.redirect(303, invoice.checkoutUrl);
  } catch (err) {
    console.error("createInvoice failed:", err);
    res.status(502).type("text").send(`Не удалось выставить счёт / Could not create the invoice: ${err instanceof OroPayError ? err.message : err}`);
  }
});

// Тело вебхука — сырое (express.raw): подпись считается по байтам, а не по разобранному JSON.
app.post("/oropay/webhook", express.raw({ type: "*/*" }), (req, res) => {
  let event;
  try {
    event = verifyWebhook(req.body, req.headers, WEBHOOK_SECRET);
  } catch (err) {
    console.warn("Webhook rejected:", err instanceof WebhookVerificationError ? err.reason : err);
    return res.sendStatus(401);
  }
  if (event.event === "invoice.paid") markPaid(event.invoice);
  res.sendStatus(200);
});

app.get("/order/:id", async (req, res) => {
  const order = orders.get(req.params.id);
  if (!order) return res.status(404).type("text").send("Заказ не найден / Order not found");
  if (order.status === "pending") {
    // Вебхук мог ещё не прийти (или не настроен) — спросим OroPay сами.
    try { markPaid(await oropay.getInvoice(order.invoiceCode)); } catch (err) { console.warn("getInvoice:", err.message); }
  }
  const paid = order.status === "paid";
  res.type("html").send(page(paid
    ? `<h1>✅ Оплачено / Paid</h1><p>Спасибо! Ваша книга: <a href="#">download.pdf</a>${order.test ? " (тест / test)" : ""}</p>`
    : `<meta http-equiv="refresh" content="5"><h1>⏳ Ждём оплату / Waiting for payment</h1>
       <p>Страница обновляется сама. / This page refreshes itself.</p>`));
});

/** Отметить заказ оплаченным один раз. Зовут вебхук и страница заказа. */
function markPaid(invoice) {
  const order = orders.get(invoice.orderId);
  if (!order || invoice.status !== "PAID" || order.status === "paid") return;
  if (invoice.test && !TEST_MODE) {
    console.warn(`Test payment ${invoice.code} ignored: the shop is in live mode`);
    return;
  }
  order.status = "paid";
  order.test = invoice.test;
  console.log(`Order ${invoice.orderId} paid (invoice ${invoice.code}${invoice.test ? ", test" : ""})`);
}

app.listen(PORT, () => console.log(`Shop: ${PUBLIC_URL} (port ${PORT}), test mode: ${TEST_MODE}`));
