import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyWebhook, signWebhook, WebhookVerificationError } from "../dist/esm/index.js";

const SECRET = "kq7wz3n9p2xr8tdm4vbc6yhj5fgs2aek9umw3rtz7npq4xcd";

// Ровно как подписывает сервер (merchantService.подписьВебхука).
// Exactly how the server signs (merchantService.подписьВебхука).
const serverSign = (secret, ts, body) => crypto.createHmac("sha256", secret).update(`${ts}\n${body}`).digest("hex");

const body = JSON.stringify({
  event: "invoice.paid",
  invoice: { code: "PRbtixbbdeoy", status: "PAID", orderId: "tg123456789-1", description: "Подписка Pro", test: false },
});

function signed(b = body, ts = String(Date.now()), secret = SECRET) {
  return { b, headers: { "x-cxc-timestamp": ts, "x-cxc-signature": serverSign(secret, ts, b), "x-cxc-invoice": "PRbtixbbdeoy" } };
}

const failsWith = (reason) => (e) => {
  assert.ok(e instanceof WebhookVerificationError, String(e));
  assert.equal(e.reason, reason);
  return true;
};

test("cross-language vector (same as Python/PHP tests and openssl)", () => {
  const b = '{"event":"invoice.paid","invoice":{"code":"PRbtixbbdeoy","description":"Подписка Pro"}}';
  assert.equal(signWebhook(SECRET, "1758801600000", b), "50dfea7deb52387fd98ce3a1418f735d926fd475c4955d7703a13e6b7a7cf396");
  assert.equal(serverSign(SECRET, "1758801600000", b), "50dfea7deb52387fd98ce3a1418f735d926fd475c4955d7703a13e6b7a7cf396");
});

test("valid: string body, Buffer body, Uint8Array, Fetch Headers, mixed-case keys", () => {
  const { b, headers } = signed();
  assert.equal(verifyWebhook(b, headers, SECRET).invoice.code, "PRbtixbbdeoy");
  assert.equal(verifyWebhook(Buffer.from(b), headers, SECRET).event, "invoice.paid");
  assert.equal(verifyWebhook(new TextEncoder().encode(b), headers, SECRET).invoice.description, "Подписка Pro");
  assert.equal(verifyWebhook(b, new Headers(headers), SECRET).event, "invoice.paid");
  const mixed = { "X-Cxc-Timestamp": headers["x-cxc-timestamp"], "X-CXC-SIGNATURE": [headers["x-cxc-signature"].toUpperCase()] };
  assert.equal(verifyWebhook(b, mixed, SECRET).event, "invoice.paid");
});

test("valid: subscription and test events use the same scheme", () => {
  const sub = JSON.stringify({ id: "evt_1", event: "subscription.renewed", subscription: { id: "5021", active: true }, createdAt: "2026-10-28T12:03:10.000Z" });
  const s = signed(sub);
  const ev = verifyWebhook(s.b, s.headers, SECRET);
  assert.equal(ev.event, "subscription.renewed");
  assert.equal(ev.id, "evt_1");
});

test("tampered body, wrong secret, tampered signature → INVALID_SIGNATURE", () => {
  const { b, headers } = signed();
  assert.throws(() => verifyWebhook(b.replace("PAID", "PA1D"), headers, SECRET), failsWith("INVALID_SIGNATURE"));
  // Разобранный и собранный заново JSON — уже другие байты.
  assert.throws(() => verifyWebhook(JSON.stringify(JSON.parse(b), null, 2), headers, SECRET), failsWith("INVALID_SIGNATURE"));
  assert.throws(() => verifyWebhook(b, headers, SECRET + "x"), failsWith("INVALID_SIGNATURE"));
  const bad = { ...headers, "x-cxc-signature": headers["x-cxc-signature"].slice(0, -1) + (headers["x-cxc-signature"].endsWith("0") ? "1" : "0") };
  assert.throws(() => verifyWebhook(b, bad, SECRET), failsWith("INVALID_SIGNATURE"));
  assert.throws(() => verifyWebhook(b, { ...headers, "x-cxc-signature": "zz" }, SECRET), failsWith("INVALID_SIGNATURE"));
  // Подпись от другой метки времени.
  assert.throws(() => verifyWebhook(b, { ...headers, "x-cxc-timestamp": String(Number(headers["x-cxc-timestamp"]) + 1) }, SECRET), failsWith("INVALID_SIGNATURE"));
});

test("stale or future timestamp → STALE_TIMESTAMP; toleranceSec is configurable", () => {
  const now = Date.now();
  const old = signed(body, String(now - 301_000));
  assert.throws(() => verifyWebhook(old.b, old.headers, SECRET), failsWith("STALE_TIMESTAMP"));
  const future = signed(body, String(now + 400_000));
  assert.throws(() => verifyWebhook(future.b, future.headers, SECRET), failsWith("STALE_TIMESTAMP"));
  assert.equal(verifyWebhook(old.b, old.headers, SECRET, { toleranceSec: 600 }).event, "invoice.paid");
  const edge = signed(body, String(now - 299_000));
  assert.equal(verifyWebhook(edge.b, edge.headers, SECRET, { now }).event, "invoice.paid");
});

test("missing / malformed headers", () => {
  const { b, headers } = signed();
  assert.throws(() => verifyWebhook(b, { "x-cxc-signature": headers["x-cxc-signature"] }, SECRET), failsWith("MISSING_TIMESTAMP"));
  assert.throws(() => verifyWebhook(b, { "x-cxc-timestamp": headers["x-cxc-timestamp"] }, SECRET), failsWith("MISSING_SIGNATURE"));
  assert.throws(() => verifyWebhook(b, { ...headers, "x-cxc-timestamp": "yesterday" }, SECRET), failsWith("INVALID_TIMESTAMP"));
  assert.throws(() => verifyWebhook(b, {}, SECRET), WebhookVerificationError);
});

test("signed but not JSON → INVALID_BODY", () => {
  const s = signed("not json");
  assert.throws(() => verifyWebhook(s.b, s.headers, SECRET), failsWith("INVALID_BODY"));
});

test("parsed object instead of raw body and empty secret are programming errors", () => {
  const { headers } = signed();
  assert.throws(() => verifyWebhook(JSON.parse(body), headers, SECRET), TypeError);
  assert.throws(() => verifyWebhook(body, headers, ""), TypeError);
});
