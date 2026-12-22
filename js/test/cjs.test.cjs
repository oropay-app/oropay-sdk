// CommonJS: require("oropay") работает так же, как import.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const oropay = require("../dist/cjs/index.js");

test("CommonJS build exports the same API", () => {
  for (const name of ["OroPay", "OroPayError", "WebhookVerificationError", "verifyWebhook", "signWebhook", "VERSION", "DEFAULT_BASE_URL"]) {
    assert.ok(name in oropay, name);
  }
  const client = new oropay.OroPay({ apiKey: "cxc_test_key_000000000000000000" });
  assert.equal(client.baseUrl, "https://oropay.app/api/merchant");
  const body = '{"event":"test","test":true}';
  const ts = String(Date.now());
  const sig = crypto.createHmac("sha256", "s3cret").update(`${ts}\n${body}`).digest("hex");
  assert.equal(oropay.verifyWebhook(body, { "x-cxc-timestamp": ts, "x-cxc-signature": sig }, "s3cret").event, "test");
});
