import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { OroPay, OroPayError, VERSION } from "../dist/esm/index.js";
import { startMock, invoiceFixture } from "./mock-server.mjs";

const KEY = "cxc_" + "a".repeat(40);
let mock, oropay;

before(async () => {
  mock = await startMock();
  oropay = new OroPay({ apiKey: KEY, baseUrl: mock.baseUrl + "/" });
});
after(() => mock.close());
beforeEach(() => { mock.requests.length = 0; mock.reply({ status: 200, json: { ok: true } }); });

test("constructor: apiKey is required, baseUrl trailing slash is trimmed", () => {
  assert.throws(() => new OroPay({ apiKey: "" }), TypeError);
  assert.throws(() => new OroPay({}), TypeError);
  assert.equal(oropay.baseUrl, mock.baseUrl);
  assert.equal(new OroPay({ apiKey: KEY }).baseUrl, "https://oropay.app/api/merchant");
});

test("createInvoice: POST /invoice, bearer auth, camelCase JSON, amount as string, no undefined fields", async () => {
  mock.reply({ status: 200, json: { ok: true, invoice: invoiceFixture({ test: true }) } });
  const inv = await oropay.createInvoice({
    amount: 5, currency: "USD", orderId: "tg123-1", description: "Ebook",
    returnUrl: "https://t.me/my_shop_bot?start=paid", paymentMethods: ["telegram", "address"], test: true,
  });
  const r = mock.last();
  assert.equal(r.method, "POST");
  assert.equal(r.path, "/api/merchant/invoice");
  assert.equal(r.headers.authorization, `Bearer ${KEY}`);
  assert.equal(r.headers["content-type"], "application/json");
  assert.equal(r.headers["user-agent"], `oropay-node/${VERSION}`);
  assert.deepEqual(r.body, {
    amount: "5", currency: "USD", orderId: "tg123-1", description: "Ebook",
    returnUrl: "https://t.me/my_shop_bot?start=paid", paymentMethods: ["telegram", "address"], test: true,
  });
  assert.equal(inv.code, "PRbtixbbdeoy");
  assert.equal(inv.test, true);
  // Стартовое предложение: комиссия 0 — SDK ничего не подставляет.
  assert.equal(inv.feePercent, "0");
});

test("createInvoice: amount is required", async () => {
  await assert.rejects(oropay.createInvoice({}), TypeError);
  assert.equal(mock.requests.length, 0);
});

test("getInvoice / cancelInvoice / listInvoices: paths, encoding, query", async () => {
  mock.reply((r) => ({ json: r.path.endsWith("/invoices")
    ? { ok: true, invoices: [invoiceFixture()], nextCursor: "PRnext" }
    : { ok: true, invoice: invoiceFixture({ status: r.path.endsWith("/cancel") ? "CANCELLED" : "PAID" }) } }));

  const got = await oropay.getInvoice("PR/x y");
  assert.equal(mock.last().method, "GET");
  assert.equal(mock.last().path, "/api/merchant/invoice/PR%2Fx%20y");
  assert.equal(got.status, "PAID");

  const cancelled = await oropay.cancelInvoice("PRbtixbbdeoy");
  assert.equal(mock.last().method, "POST");
  assert.equal(mock.last().path, "/api/merchant/invoice/PRbtixbbdeoy/cancel");
  assert.equal(mock.last().raw, "");
  assert.equal(cancelled.status, "CANCELLED");

  const page = await oropay.listInvoices({ status: "PAID", limit: 50, cursor: "PRprev" });
  assert.equal(mock.last().path, "/api/merchant/invoices");
  assert.deepEqual(mock.last().query, { status: "PAID", limit: "50", cursor: "PRprev" });
  assert.equal(page.nextCursor, "PRnext");
  assert.equal(page.invoices.length, 1);

  await oropay.listInvoices();
  assert.deepEqual(mock.last().query, {});
  await assert.rejects(oropay.getInvoice(""), TypeError);
});

test("address payments: networks, create (qr made absolute), list", async () => {
  mock.reply((r) => {
    if (r.path.endsWith("/networks")) return { json: { ok: true, networks: [{ network: "TRON:USDT", label: "USDT · TRC-20", coin: "USDT", minUsd: 1, ttlMin: 25 }] } };
    const p = { code: "abc", status: "waiting", network: "TRON:USDT", label: "USDT · TRC-20", coin: "USDT", address: "TXyz", payAmount: "5.53", amount: "5", surcharge: "0.5", createdAt: "x", expiresAt: "y", now: "z", qr: "/api/public/donate/invoice/abc/qr.png" };
    return { json: r.method === "POST" ? { ok: true, payment: p } : { ok: true, payments: [p] } };
  });
  const nets = await oropay.getNetworks();
  assert.equal(mock.last().path, "/api/merchant/networks");
  assert.equal(nets[0].network, "TRON:USDT");

  const pay = await oropay.createAddressPayment("PRbtixbbdeoy", "TRON:USDT");
  assert.equal(mock.last().path, "/api/merchant/invoice/PRbtixbbdeoy/address");
  assert.deepEqual(mock.last().body, { network: "TRON:USDT" });
  assert.equal(pay.qr, mock.baseUrl.replace("/api/merchant", "") + "/api/public/donate/invoice/abc/qr.png");

  const list = await oropay.listAddressPayments("PRbtixbbdeoy");
  assert.equal(mock.last().method, "GET");
  assert.match(list[0].qr, /^http:\/\/127\.0\.0\.1:\d+\/api\/public\//);
});

test("payouts: balance, cheques, transfer — snake_case body as in the docs", async () => {
  mock.reply((r) => ({ json: { ok: true, repeated: false, cheque: { id: "1", code: "CQabc" }, cheques: [], transfer: { id: "9" }, balances: [], payouts: { enabled: true } } }));

  const bal = await oropay.getBalance();
  assert.equal(mock.last().path, "/api/merchant/v1/balance");
  assert.equal("ok" in bal, false);
  assert.equal(bal.payouts.enabled, true);

  const ch = await oropay.createCheque({ spendId: "task-1", asset: "USDT", amount: "0.5", activations: 20, expiresInDays: 7, newUsersOnly: true });
  assert.equal(mock.last().path, "/api/merchant/v1/cheques");
  assert.deepEqual(mock.last().body, { spend_id: "task-1", asset: "USDT", amount: "0.5", activations: 20, expires_in_days: 7, new_users_only: true });
  assert.equal(ch.repeated, false);
  assert.equal(ch.cheque.code, "CQabc");

  await oropay.listCheques({ status: "ACTIVE", count: 10, offset: 20 });
  assert.deepEqual(mock.last().query, { status: "ACTIVE", count: "10", offset: "20" });

  await oropay.cancelCheque("CQabc");
  assert.equal(mock.last().method, "DELETE");
  assert.equal(mock.last().path, "/api/merchant/v1/cheques/CQabc");

  await oropay.transfer({ spendId: "t-1", userId: 123456789, asset: "USDT", amount: 1.25, comment: "Task #1" });
  assert.deepEqual(mock.last().body, { spend_id: "t-1", user_id: "123456789", asset: "USDT", amount: "1.25", comment: "Task #1" });
});

test("stars: price, order, lookup", async () => {
  mock.reply({ json: { ok: true, repeated: false, price: "1.58", name: "Alex", order: { id: "7", status: "processing" }, orders: [{ id: "7" }] } });
  const p = await oropay.getStarsPrice({ stars: 100, username: "alex" });
  assert.equal(mock.last().path, "/api/merchant/v1/stars/price");
  assert.deepEqual(mock.last().query, { stars: "100", username: "alex" });
  assert.equal(p.price, "1.58");
  const o = await oropay.buyStars({ spendId: "order-1", username: "@alex", stars: 100, maxPrice: 1.6 });
  assert.equal(mock.last().path, "/api/merchant/v1/stars");
  assert.deepEqual(mock.last().body, { spend_id: "order-1", username: "@alex", stars: 100, max_price: "1.6" });
  assert.equal(o.order.status, "processing");
  await oropay.buyStars({ spendId: "order-2", username: "alex", stars: 50 });
  assert.deepEqual(mock.last().body, { spend_id: "order-2", username: "alex", stars: 50 });
  assert.equal((await oropay.getStarsOrder("7")).id, "7");
  assert.equal(mock.last().path, "/api/merchant/v1/stars/7");
  assert.equal((await oropay.listStarsOrders({ spendId: "order-1" })).length, 1);
  assert.deepEqual(mock.last().query, { spend_id: "order-1" });
});

test("refunds: refund body and list", async () => {
  mock.reply({ json: { ok: true, repeated: true, refund: { refundId: "r1" }, refunds: [], refundedTotal: "40", refundable: "61.26", invoice: invoiceFixture() } });
  const r = await oropay.refund("PRbtixbbdeoy", { refundId: "order-1024-r1", amount: "40", reason: "Out of stock" });
  assert.equal(mock.last().path, "/api/merchant/v1/invoices/PRbtixbbdeoy/refund");
  assert.deepEqual(mock.last().body, { refund_id: "order-1024-r1", amount: "40", reason: "Out of stock" });
  assert.equal(r.repeated, true);
  assert.equal(r.refundable, "61.26");

  await oropay.refund("PRbtixbbdeoy", { refundId: "full" });
  assert.deepEqual(mock.last().body, { refund_id: "full" });

  const list = await oropay.listRefunds("PRbtixbbdeoy");
  assert.equal(mock.last().path, "/api/merchant/v1/invoices/PRbtixbbdeoy/refunds");
  assert.equal(list.refundedTotal, "40");
});

test("subscriptions: plans and access check", async () => {
  mock.reply((r) => {
    if (r.path.startsWith("/api/merchant/v1/plans")) return { json: { ok: true, repeated: false, plan: { code: "SBk3", active: !r.path.endsWith("/disable") }, plans: [{ code: "SBk3" }] } };
    if (r.path === "/api/merchant/v1/subscriptions") return { json: r.query.user_id === "111111" ? { ok: true, active: true, subscriptions: [{ id: "5021", active: true }] } : { ok: true, active: false, subscriptions: [] } };
    return { json: { ok: true, repeated: false, subscription: { id: "5021", status: r.path.endsWith("/cancel") ? "cancelled" : "active" } } };
  });

  const created = await oropay.createPlan({ name: "VIP", asset: "USDT", price: "9.99", periodDays: 30, trialDays: 3, planId: "vip-monthly" });
  assert.deepEqual(mock.last().body, { name: "VIP", asset: "USDT", price: "9.99", period_days: 30, trial_days: 3, plan_id: "vip-monthly" });
  assert.equal(created.plan.code, "SBk3");

  assert.equal((await oropay.listPlans())[0].code, "SBk3");
  assert.equal((await oropay.disablePlan("SBk3")).active, false);
  assert.equal(mock.last().path, "/api/merchant/v1/plans/SBk3/disable");
  assert.equal((await oropay.enablePlan("SBk3")).active, true);

  const list = await oropay.listSubscriptions({ userId: 111111, plan: "SBk3", status: "active", limit: 10 });
  assert.deepEqual(mock.last().query, { user_id: "111111", plan: "SBk3", status: "active", limit: "10" });
  assert.equal(list.active, true);
  assert.equal(await oropay.hasAccess(111111), true);
  assert.equal(await oropay.hasAccess(222222, { plan: "SBk3" }), false);

  assert.equal((await oropay.getSubscription("5021")).id, "5021");
  const c = await oropay.cancelSubscription(5021);
  assert.equal(mock.last().path, "/api/merchant/v1/subscriptions/5021/cancel");
  assert.equal(c.subscription.status, "cancelled");
});

test("errors: old invoice route — text error, no code", async () => {
  mock.reply({ status: 401, json: { ok: false, error: "неизвестный ключ" } });
  await assert.rejects(oropay.getInvoice("PRx"), (e) => {
    assert.ok(e instanceof OroPayError);
    assert.equal(e.status, 401);
    assert.equal(e.code, null);
    assert.equal(e.message, "неизвестный ключ");
    return true;
  });
  mock.reply({ status: 409, json: { ok: false, error: "orderId уже использован с другой суммой или валютой" } });
  await assert.rejects(oropay.createInvoice({ amount: "1" }), { status: 409, code: null });
});

test("errors: /v1 code and extra fields are kept", async () => {
  mock.reply({ status: 403, json: { ok: false, code: "DAILY_LIMIT_EXCEEDED", error: "limit", limitUsd: 500, spentUsd: 498.1, leftUsd: 1.9 } });
  await assert.rejects(oropay.transfer({ spendId: "x", userId: "1234", asset: "USDT", amount: "5" }), (e) => {
    assert.equal(e.status, 403);
    assert.equal(e.code, "DAILY_LIMIT_EXCEEDED");
    assert.equal(e.data.leftUsd, 1.9);
    return true;
  });
});

test("errors: 429 without ok, non-JSON (Cloudflare) page, network and timeout", async () => {
  mock.reply({ status: 429, json: { error: "Слишком часто. Магазину положено не больше 120 запросов в минуту." } });
  await assert.rejects(oropay.listInvoices(), { status: 429, code: null, message: /120/ });

  mock.reply({ status: 403, text: "error code: 1010" });
  await assert.rejects(oropay.getBalance(), { status: 403, message: "HTTP 403: error code: 1010" });

  mock.reply({ destroy: true });
  await assert.rejects(oropay.getBalance(), { status: 0, code: "NETWORK_ERROR" });

  mock.reply({ delayMs: 300, json: { ok: true } });
  const slow = new OroPay({ apiKey: KEY, baseUrl: mock.baseUrl, timeoutMs: 50 });
  await assert.rejects(slow.getBalance(), { status: 0, code: "TIMEOUT" });
});

test("custom fetch is used", async () => {
  const calls = [];
  const client = new OroPay({
    apiKey: KEY, baseUrl: "https://example.test/api/merchant",
    fetch: async (url, init) => { calls.push({ url, init }); return { status: 200, ok: true, text: async () => JSON.stringify({ ok: true, plans: [] }) }; },
  });
  assert.deepEqual(await client.listPlans(), []);
  assert.equal(calls[0].url, "https://example.test/api/merchant/v1/plans");
  assert.equal(calls[0].init.method, "GET");
});
